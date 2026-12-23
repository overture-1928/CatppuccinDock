"""Combine saved grids without changing widget identities or the order within each grid."""


def stack_groups(groups, bottom=0):
    for group in groups:
        if not group:
            continue
        shift = max(0, bottom - min(item['layout']['y'] for item in group))
        for item in group:
            layout = item['layout']
            moved = layout | {'y': layout['y'] + shift}
            bottom = max(bottom, moved['y'] + moved['h'])
            yield item | {'layout': moved}


def detach_tabs(rows, tabs, bottom=0):
    """Normalise old DB and trash records using the saved tab order."""
    groups = {None: []}
    for tab in sorted(tabs, key=lambda t: (t['position'], t['id'])):
        groups[tab['id']] = []
    for row in rows:
        groups[row.get('tab_id')].append(row)
    return [row | {'tab_id': None} for row in stack_groups(groups.values(), bottom)]
