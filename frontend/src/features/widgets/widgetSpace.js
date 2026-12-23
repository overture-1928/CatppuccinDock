// Find a gap without moving existing cards, locked cards or stacks.
export function newWidgetTile(tiles) {
  const w=tiles.length ? 6 : 12;
  const h=3;
  const candidateRows=[...new Set([0,...tiles.map(tile=>tile.y+tile.h)])].sort((a,b)=>a-b);
  for (const y of candidateRows) {
    for (const x of [0,6]) {
      if (x+w<=12 && tiles.every(t=>x+w<=t.x || x>=t.x+t.w || y+h<=t.y || y>=t.y+t.h))
        return {i:"new-widget",x,y,w,h,side:false,footer:false};
    }
  }
  throw new Error("북마크에 배치할 공간을 확인하세요.");
}
