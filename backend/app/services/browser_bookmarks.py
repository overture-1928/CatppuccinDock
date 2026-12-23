"""Read Netscape browser bookmark exports without rendering their HTML."""
import hashlib
import json
from html.parser import HTMLParser
from pydantic import HttpUrl
from fastapi import HTTPException
from sqlalchemy import func, select

from app.db.models import Bookmark, BookmarkVisit, Category, Tab
from .bookmark_protection import protection_reasons
from .library import allowed_link_ids, shared_links_for_bookmarks
from .proxy import url_key
from .trash import columns, erase, remember

class BrowserBookmarks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.folders=[];self.frames=[];self.pending=None;self.capture=None;self.text=[];self.href=None;self.rows=[];self.skipped=0
    def handle_starttag(self, tag, attrs):
        tag=tag.lower()
        if tag=='dl':
            if len(self.frames)>=20:raise HTTPException(422,'폴더 단계가 너무 깊습니다.')
            pushed=self.pending is not None
            self.frames.append(pushed)
            if pushed:self.folders.append(self.pending)
            self.pending=None
        elif tag in ('h3','a'):
            self.capture=tag;self.text=[];self.href=dict(attrs).get('href') if tag=='a' else None
    def handle_data(self, data):
        if self.capture and sum(map(len,self.text))<2048:self.text.append(data[:2048])
    def handle_endtag(self, tag):
        tag=tag.lower()
        if tag=='dl' and self.frames:
            if self.frames.pop():self.folders.pop()
        if tag!=self.capture:return
        title=' '.join(''.join(self.text).split())
        if tag=='h3':self.pending=title[:80] or '이름 없는 폴더'
        elif tag=='a':
            try:
                url=HttpUrl(self.href)
                if url.username or url.password or len(str(url))>2048:raise ValueError('Invalid URL')
                self.rows.append({'name':title[:120] or url.host,'url':str(url),'folders':list(self.folders)})
                if len(self.rows)>10000:raise HTTPException(422,'한 번에 최대 10,000개 북마크를 가져올 수 있습니다.')
            except (ValueError,TypeError):self.skipped+=1
        self.capture=None;self.text=[]

def parse_bookmarks(text):
    if len(text.encode('utf-8'))>5*1024*1024:raise HTTPException(413,'브라우저 북마크는 최대 5MB입니다.')
    parser=BrowserBookmarks()
    try:parser.feed(text);parser.close()
    except (ValueError,RecursionError) as error:raise HTTPException(422,'북마크 HTML을 읽을 수 없습니다.') from error
    if not parser.rows:raise HTTPException(422,'가져올 HTTP/HTTPS 북마크가 없습니다.')
    # Preserve every folder path as a category under one import tab.
    categories={}
    for row in parser.rows:
        path=' / '.join(row['folders'])[:80] or '기본'
        categories.setdefault(path,[]).append({'name':row['name'],'url':row['url'],'icon':'world','icon_color':'auto'})
    if len(categories)>500:raise HTTPException(422,'한 번에 최대 500개 폴더를 가져올 수 있습니다.')
    return {'format':'CatppuccinDock','version':1,'tabs':[{'name':'브라우저 북마크','banner':'none','background_key':None,
        'categories':[{'name':name,'links':links} for name,links in categories.items()]}],'images':[],'settings':None},parser.skipped


def existing_urls(db, user):
    links = db.execute(select(Bookmark.id, Bookmark.url).where(Bookmark.user_id == user.id)).all()
    shared = shared_links_for_bookmarks(db, [key for key, _ in links])
    allowed = allowed_link_ids(db, user) if shared else set()
    return {url_key(shared[key].url if key in shared else url)
            for key, url in links if key not in shared or shared[key].id in allowed}


def apply_selection(db, user, document, chosen, category_id):
    # Resolve selection and duplicates before creating any folders. Source indices refer
    # to the full preview even when earlier folders were skipped entirely.
    destination = None
    if category_id:
        destination = db.scalar(select(Category).join(Tab, Category.tab_id == Tab.id).where(
            Category.id == category_id, Category.user_id == user.id, Tab.user_id == user.id))
        if not destination:
            raise HTTPException(409, '선택한 카테고리를 찾을 수 없습니다. 다시 미리 보세요.')
    existing = existing_urls(db, user)
    groups = {}
    index = duplicates = 0
    source = document['tabs'][0]
    for folder in source['categories']:
        for link in folder['links']:
            index += 1
            if str(index - 1) not in chosen:
                continue
            url = url_key(link['url'])
            if url in existing:
                duplicates += 1
                continue
            existing.add(url)
            groups.setdefault(destination.name if destination else folder['name'], []).append(link)

    categories = {}
    if groups and not destination:
        tabs = list(db.scalars(select(Tab).where(Tab.user_id == user.id).order_by(Tab.position, Tab.id)))
        tab = next((item for item in tabs if item.name == source['name']), None)
        if not tab:
            tab = Tab(user_id=user.id, name=source['name'], banner='none',
                      position=max((item.position for item in tabs), default=-1) + 1)
            db.add(tab)
            db.flush()
        for item in db.scalars(select(Category).where(Category.user_id == user.id,
                                                    Category.tab_id == tab.id).order_by(Category.position, Category.id)):
            categories.setdefault(item.name, item)
        next_position = max((item.position for item in categories.values()), default=-1) + 1
        for name in groups:
            if name not in categories:
                category = Category(user_id=user.id, tab_id=tab.id, name=name, position=next_position)
                db.add(category)
                categories[name] = category
                next_position += 1
        db.flush()
    if destination:
        categories[destination.name] = destination

    positions = dict(db.execute(select(Bookmark.category_id, func.max(Bookmark.position))
                                .where(Bookmark.user_id == user.id).group_by(Bookmark.category_id)).all())
    created = []
    for name, links in groups.items():
        key = categories[name].id
        for pos, link in enumerate(links, positions.get(key, -1) + 1):
            created.append(Bookmark(user_id=user.id, category_id=key, position=min(pos, 10000),
                                    name=link['name'], url=link['url'], icon=link['icon'], icon_color=link['icon_color']))
    db.add_all(created)
    db.flush()
    undo_id = None
    if destination and created:
        # A one-off import into an existing category must not change browser sync state.
        undo_id = remember(db, user.id, "bookmark-import", f"북마크 {len(created)}개 가져오기",
                           {"ids": [bookmark.id for bookmark in created], "revision": _revision(created)})
    elif not destination and chosen:
        from .bookmark_sync import capture
        capture(db, user.id, document)
    return {"added": len(created), "duplicates": duplicates, "restricted": 0, "undo_id": undo_id,
            "first_id": created[0].id if created else None}


def _revision(rows):
    # Keep only IDs and a digest in the undo log, even for very large imports.
    values = {row.id: columns(row) for row in rows}
    return hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()


def undo_selection(db, user, data):
    ids = data["ids"]
    rows = list(db.scalars(select(Bookmark).where(Bookmark.user_id == user.id, Bookmark.id.in_(ids))))
    if _revision(rows) != data["revision"]:
        raise HTTPException(409, '가져온 뒤 변경된 북마크가 있어 취소하지 않았습니다.')
    reasons = protection_reasons(db, user, rows, shared_links_for_bookmarks(db, ids))
    if any(reasons.values()) or db.scalar(select(BookmarkVisit.bookmark_id).where(
            BookmarkVisit.bookmark_id.in_(ids)).limit(1)):
        raise HTTPException(409, '가져온 뒤 방문했거나 연결된 북마크가 있어 취소하지 않았습니다.')
    erase(db, {"bookmarks": [{"id": key} for key in ids], "categories": [], "tabs": []})
