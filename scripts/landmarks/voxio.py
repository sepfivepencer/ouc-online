"""Minimal MagicaVoxel .vox writer/reader (version 150, multi-model scene graph)."""
import struct
import numpy as np

def _s(b): return struct.pack('<i', len(b)) + b
def _dict(d):
    out = struct.pack('<i', len(d))
    for k, v in d.items():
        out += _s(k.encode()) + _s(str(v).encode())
    return out
def _chunk(cid, content=b'', children=b''):
    return cid.encode() + struct.pack('<ii', len(content), len(children)) + content + children

def write_vox(path, models, palette, materials=None):
    """models: list of (name, numpy uint8 array [X,Y,Z], translation (tx,ty,tz)).
    palette: 256 RGBA, palette[i] = color index i (index 0 unused)."""
    body = b''
    for _, V, _ in models:
        X, Y, Z = V.shape
        body += _chunk('SIZE', struct.pack('<iii', X, Y, Z))
        xs, ys, zs = V.nonzero()
        data = np.stack([xs, ys, zs, V[xs, ys, zs]], 1).astype(np.uint8).tobytes()
        body += _chunk('XYZI', struct.pack('<i', len(xs)) + data)
    # scene graph: nTRN(0) -> nGRP(1) -> [nTRN(2k+2) -> nSHP(2k+3)]
    n = len(models)
    body += _chunk('nTRN', struct.pack('<i', 0) + _dict({}) + struct.pack('<iiii', 1, -1, -1, 1) + _dict({}))
    body += _chunk('nGRP', struct.pack('<i', 1) + _dict({}) + struct.pack('<i', n) + b''.join(struct.pack('<i', 2 + 2 * k) for k in range(n)))
    for k, (name, V, t) in enumerate(models):
        body += _chunk('nTRN', struct.pack('<i', 2 + 2 * k) + _dict({'_name': name}) +
                       struct.pack('<iiii', 3 + 2 * k, -1, 0, 1) + _dict({'_t': '%d %d %d' % t}))
        body += _chunk('nSHP', struct.pack('<i', 3 + 2 * k) + _dict({}) + struct.pack('<ii', 1, k) + _dict({}))
    body += _chunk('LAYR', struct.pack('<i', 0) + _dict({'_name': 'building'}) + struct.pack('<i', -1))
    # RGBA chunk: entry j holds color index j+1
    rgba = b''.join(struct.pack('<BBBB', *palette[j + 1]) for j in range(255)) + struct.pack('<BBBB', 0, 0, 0, 0)
    body += _chunk('RGBA', rgba)
    for mid, props in (materials or {}).items():
        body += _chunk('MATL', struct.pack('<i', mid) + _dict(props))
    with open(path, 'wb') as f:
        f.write(b'VOX ' + struct.pack('<i', 150) + _chunk('MAIN', b'', body))

def read_vox(path):
    """Independent reader: returns dict with models [(size, voxels)], transforms, palette."""
    b = open(path, 'rb').read()
    assert b[:4] == b'VOX ', 'bad magic'
    ver = struct.unpack_from('<i', b, 4)[0]
    assert b[8:12] == b'MAIN'
    mc, mch = struct.unpack_from('<ii', b, 12)
    assert 20 + mc + mch == len(b), 'MAIN size mismatch'
    i = 20 + mc
    out = dict(version=ver, models=[], ntrn={}, nshp={}, ngrp={}, palette=None, matl={}, chunks=[])
    size = None
    def rd_str(o):
        n = struct.unpack_from('<i', b, o)[0]; return b[o + 4:o + 4 + n].decode(), o + 4 + n
    def rd_dict(o):
        n = struct.unpack_from('<i', b, o)[0]; o += 4; d = {}
        for _ in range(n):
            k, o = rd_str(o); v, o = rd_str(o); d[k] = v
        return d, o
    while i < len(b):
        cid = b[i:i + 4].decode(); c, ch = struct.unpack_from('<ii', b, i + 4); o = i + 12
        out['chunks'].append(cid)
        if cid == 'SIZE':
            size = struct.unpack_from('<iii', b, o)
        elif cid == 'XYZI':
            nv = struct.unpack_from('<i', b, o)[0]
            assert c == 4 + 4 * nv
            vox = [struct.unpack_from('<BBBB', b, o + 4 + 4 * k) for k in range(nv)]
            out['models'].append((size, vox))
        elif cid == 'nTRN':
            nid = struct.unpack_from('<i', b, o)[0]; a, o2 = rd_dict(o + 4)
            child, _, layer, nf = struct.unpack_from('<iiii', b, o2); fr, _ = rd_dict(o2 + 16)
            out['ntrn'][nid] = dict(attr=a, child=child, layer=layer, frame=fr)
        elif cid == 'nGRP':
            nid = struct.unpack_from('<i', b, o)[0]; a, o2 = rd_dict(o + 4)
            nc = struct.unpack_from('<i', b, o2)[0]
            out['ngrp'][nid] = list(struct.unpack_from('<%di' % nc, b, o2 + 4))
        elif cid == 'nSHP':
            nid = struct.unpack_from('<i', b, o)[0]; a, o2 = rd_dict(o + 4)
            nm, mid = struct.unpack_from('<ii', b, o2)
            out['nshp'][nid] = mid
        elif cid == 'RGBA':
            out['palette'] = [(0, 0, 0, 0)] + [struct.unpack_from('<BBBB', b, o + 4 * j) for j in range(255)]
        elif cid == 'MATL':
            mid = struct.unpack_from('<i', b, o)[0]; d, _ = rd_dict(o + 4); out['matl'][mid] = d
        i = o + c + ch
    assert i == len(b)
    return out
