"""Run with the gamedata branch checkout as argument. Pack the editor workspace."""
import gzip, hashlib, json, pathlib, sys

for game in ('CS', 'CoP'):
    root = pathlib.Path(sys.argv[1]) / game
    data = root / 'gamedata'
    records = {}
    payload = bytearray()
    for file in sorted(data.rglob('*')):
        if not file.is_file():
            continue
        path = file.relative_to(data).as_posix().lower()
        if not path.endswith('/level.ltx') and not path.startswith(('configs/', 'scripts/', 'spawns/', 'textures/ui/')):
            continue
        raw = file.read_bytes()
        assert path not in records
        records[path] = [len(payload), len(raw), hashlib.sha256(raw).hexdigest()]
        payload.extend(raw)
    header = json.dumps(records, separators=(',', ':')).encode()
    blob = len(header).to_bytes(4, 'little') + header + payload
    (root / 'workspace.gz').write_bytes(gzip.compress(blob, compresslevel=4, mtime=0))
    print(game, len(records), len(blob))
