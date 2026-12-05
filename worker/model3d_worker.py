"""隊友電腦上的「轉模型工人」：向遊戲伺服器領武器圖，用 Stable Fast 3D 轉成立體模型再傳回去。

它只會往外連（連到遊戲伺服器），這台電腦不用開任何對外的埠。
轉換本身用的是 picture-to-3d 這個 skill 的三支腳本（fast3d.py、shapes.py、toon.py），這支只負責領工作和回傳。

啟動（用 SF3D 自己的 Python）：
    ARSENAL_URL=https://arsenal.looptw.com WORKER_TOKEN=… SF3D_DIR=… \\
        <stable-fast-3d>/.venv/bin/python model3d_worker.py

環境變數：
    ARSENAL_URL    遊戲伺服器網址
    WORKER_TOKEN   和伺服器 .env 裡的 WORKER_TOKEN 一樣的那串字
    SF3D_DIR       stable-fast-3d 資料夾（預設 ~/stable-fast-3d）
    DRAW3D_DIR     放 fast3d.py、shapes.py、toon.py 的資料夾（預設 ~/draw3d）
"""
import base64
import faulthandler
import json
import os
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

URL = os.environ.get("ARSENAL_URL", "https://arsenal.looptw.com").rstrip("/")
TOKEN = os.environ.get("WORKER_TOKEN", "")
DRAW3D_DIR = Path(os.environ.get("DRAW3D_DIR", "~/draw3d")).expanduser()
GIVE_UP_AFTER = 120  # 一張圖轉超過這麼久就當作卡住，結束程式（外層的迴圈會重新啟動）

# 遊戲裡的武器種類（中文）→ skill 的形狀詞。對不上的交給 skill 自己看圖判斷。
KIND_SHAPES = [
    ("blade", "劍刀匕刃矛槍戟叉苦無鏢針刺鐮"),
    ("hammer", "錘槌鎚"),
    ("axe", "斧鎬"),
    ("round", "杖棒棍瓶壺弓弩砲炮銃筒傘鞭笛"),
    ("flat", "盾幣牌扇鑰"),
    ("box", "書箱盒"),
]


def shape_for(kind):
    for shape, chars in KIND_SHAPES:
        if any(c in kind for c in chars):
            return shape
    return None


def say(text):
    print(f"[{time.strftime('%H:%M:%S')}] {text}", flush=True)


def call(path, data=None, timeout=60, content_type="application/octet-stream"):
    headers = {"X-Worker-Token": TOKEN, "User-Agent": "arsenal-model3d-worker"}
    if data is not None:
        headers["Content-Type"] = content_type
    request = urllib.request.Request(URL + path, data=data, headers=headers, method="POST" if data is not None else "GET")
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.status, response.read()


def report_failure(job_id, error):
    query = urllib.parse.urlencode({"id": job_id, "error": str(error)[:200]})
    try:
        call(f"/api/worker/result?{query}", data=b"")
    except Exception as problem:  # 回報不了就算了，伺服器那邊會自己逾時
        say(f"失敗也回報不了：{type(problem).__name__}: {problem}")


def main():
    if not TOKEN:
        sys.exit("沒有設定 WORKER_TOKEN，伺服器不會理這個工人")
    if not (DRAW3D_DIR / "fast3d.py").is_file():
        sys.exit(f"在 {DRAW3D_DIR} 找不到 fast3d.py，請設定 DRAW3D_DIR")
    sys.path.insert(0, str(DRAW3D_DIR))
    import fast3d  # skill 的轉換程式

    say("載入 AI 模型（只做一次，約半分鐘）…")
    started = time.time()
    model, session, device = fast3d.load()
    try:
        import shapes
        look = shapes.recogniser(model, device)
    except Exception as error:
        look = None
        say(f"認不出物品種類的功能沒開（{type(error).__name__}: {error}），一律用一般形狀")
    say(f"準備好了（{time.time() - started:.0f} 秒，使用 {device}）。連到 {URL}，等武器圖進來…")

    work_dir = Path(tempfile.mkdtemp(prefix="arsenal-worker-"))
    trouble = 0
    while True:
        try:
            status, body = call("/api/worker/next", timeout=40)
            trouble = 0
        except urllib.error.HTTPError as error:
            if error.code in (401, 404):
                sys.exit(f"伺服器不接受這個工人（{error.code}）：WORKER_TOKEN 不對，或伺服器沒有設定 WORKER_TOKEN")
            trouble += 1
            say(f"領工作失敗（{error.code}），{min(30, 2 * trouble)} 秒後再試")
            time.sleep(min(30, 2 * trouble))
            continue
        except Exception as error:
            trouble += 1
            say(f"連不上伺服器（{type(error).__name__}: {error}），{min(30, 2 * trouble)} 秒後再試")
            time.sleep(min(30, 2 * trouble))
            continue
        if status == 204 or not body:
            continue  # 這段時間沒有工作，馬上再問

        job = json.loads(body)
        job_id, kind = job["id"], job.get("kind") or ""
        style = shape_for(kind)
        say(f"收到一張武器圖（種類：{kind or '不明'}，形狀：{style or '自動判斷'}）")
        picture = work_dir / f"{job_id}.png"
        result = picture.with_name(picture.stem + "_3d.glb")
        try:
            picture.write_bytes(base64.b64decode(job["image"].split(",", 1)[1]))
            begun = time.time()
            # 卡住時印出卡在哪裡並結束，不要永遠掛著
            faulthandler.dump_traceback_later(GIVE_UP_AFTER, exit=True)
            try:
                fast3d.convert(picture, model, session, look, style)
            finally:
                faulthandler.cancel_dump_traceback_later()
            data = result.read_bytes()
            try:  # 瘦身失敗就傳原本的，不影響能不能用
                from slim_glb import slim_glb
                slim = slim_glb(data)
                say(f"瘦身 {len(data) / 1024:.0f} KB → {len(slim) / 1024:.0f} KB")
                data = slim
            except Exception as error:
                say(f"瘦身失敗，傳原本的（{type(error).__name__}: {error}）")
            call(f"/api/worker/result?id={job_id}", data=data, timeout=120)
            say(f"完成並傳回（{time.time() - begun:.1f} 秒，{len(data) / 1024:.0f} KB）")
        except Exception as error:
            say(f"這張失敗：{type(error).__name__}: {error}")
            report_failure(job_id, f"{type(error).__name__}: {error}")
        finally:
            for file in (picture, result):
                file.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
