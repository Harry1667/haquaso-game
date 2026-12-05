"""把轉好的 GLB 瘦身再上傳：遊戲裡用的是不受光的材質，法線用不到；描邊那層也不需要貼圖座標；
索引數字不大時改用兩個位元組；貼圖太大就縮小。形狀和顏色不變。只用標準函式庫（縮貼圖才需要 Pillow）。"""
import io
import json
import struct

SIZES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
BYTES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
TEXTURE_MAX = 512  # 貼圖最長邊


def _shrink_image(data, mime):
    """貼圖比 TEXTURE_MAX 大就縮小重存。沒有 Pillow 或出錯就原樣傳回。"""
    try:
        from PIL import Image
        image = Image.open(io.BytesIO(data))
        if max(image.size) <= TEXTURE_MAX:
            return data, mime
        image.thumbnail((TEXTURE_MAX, TEXTURE_MAX), Image.LANCZOS)
        out = io.BytesIO()
        if mime == "image/jpeg":
            image.convert("RGB").save(out, "JPEG", quality=85, optimize=True)
        else:
            image.save(out, "PNG", optimize=True)
        return (out.getvalue(), mime) if out.tell() < len(data) else (data, mime)
    except Exception as error:  # 縮不了不影響模型能不能用
        print(f"貼圖沒有縮小（{type(error).__name__}: {error}）", flush=True)
        return data, mime


def slim_glb(glb):
    if glb[:4] != b"glTF":
        raise ValueError("不是 GLB")
    json_len = struct.unpack_from("<I", glb, 12)[0]
    doc = json.loads(glb[20:20 + json_len])
    bin_start = 20 + json_len + 8
    old = glb[bin_start:bin_start + struct.unpack_from("<I", glb, 20 + json_len)[0]]
    views, accessors = doc.get("bufferViews", []), doc.get("accessors", [])
    if any("byteStride" in v for v in views) or any("sparse" in a for a in accessors):
        return glb  # 交錯排列或稀疏的資料不處理，原樣傳回

    def accessor_bytes(a):
        view = views[a["bufferView"]]
        start = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        return old[start:start + a["count"] * SIZES[a["type"]] * BYTES[a["componentType"]]]

    chunks, new_views, new_accessors, remap = [], [], [], {}

    def add_view(data, target=None):
        offset = sum(len(c) for c in chunks)
        chunks.append(data + b"\0" * (-len(data) % 4))
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target:
            view["target"] = target
        new_views.append(view)
        return len(new_views) - 1

    def keep(index, as_index=False):
        if index in remap:
            return remap[index]
        a = dict(accessors[index])
        data = accessor_bytes(a)
        if as_index and a["componentType"] == 5125:
            values = struct.unpack(f"<{a['count']}I", data)
            if max(values, default=0) < 65535:
                data, a["componentType"] = struct.pack(f"<{a['count']}H", *values), 5123
        a["bufferView"] = add_view(data, 34963 if as_index else 34962)
        a.pop("byteOffset", None)
        new_accessors.append(a)
        remap[index] = len(new_accessors) - 1
        return remap[index]

    for mesh in doc.get("meshes", []):
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            attrs.pop("NORMAL", None)
            attrs.pop("TANGENT", None)
            if mesh.get("name") == "outline":
                attrs.pop("TEXCOORD_0", None)
            prim["attributes"] = {name: keep(i) for name, i in attrs.items()}
            if "indices" in prim:
                prim["indices"] = keep(prim["indices"], as_index=True)
            prim.pop("targets", None)
    for image in doc.get("images", []):
        if "bufferView" not in image:
            continue
        view = views[image["bufferView"]]
        data = old[view.get("byteOffset", 0):view.get("byteOffset", 0) + view["byteLength"]]
        data, image["mimeType"] = _shrink_image(data, image.get("mimeType", "image/png"))
        image["bufferView"] = add_view(data)

    body = b"".join(chunks)
    doc["bufferViews"], doc["accessors"] = new_views, new_accessors
    doc["buffers"] = [{"byteLength": len(body)}]
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    total = 12 + 8 + len(text) + 8 + len(body)
    return b"".join([b"glTF", struct.pack("<II", 2, total), struct.pack("<I", len(text)), b"JSON", text,
                     struct.pack("<I", len(body)), b"BIN\0", body])


if __name__ == "__main__":
    import sys
    import zlib
    for name in sys.argv[1:]:
        before = open(name, "rb").read()
        after = slim_glb(before)
        open(name.replace(".glb", ".slim.glb"), "wb").write(after)
        print(f"{name}: {len(before) // 1024} KB → {len(after) // 1024} KB（壓縮後 {len(zlib.compress(before, 6)) // 1024} → {len(zlib.compress(after, 6)) // 1024} KB）")
