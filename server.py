import asyncio, csv, json, os, socket, time, io, traceback
from pathlib import Path

import qrcode, qrcode.image.svg
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Request
from fastapi.responses import FileResponse, Response, JSONResponse
from fastapi.staticfiles import StaticFiles

from game import Game

BASE = Path(__file__).parent


def _port() -> int:
    raw = os.environ.get("PORT", "8000")
    try:
        n = int(raw)
    except (TypeError, ValueError):
        return 8000
    return n if 1 <= n <= 65535 else 8000


PORT = _port()
GRACE = 120  # сколько секунд ждём вернувшегося студента в лобби

app = FastAPI()
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")


@app.middleware("http")
async def hide_host_page(request: Request, call_next):
    # страница ведущего лежит в static, не отдаём её студентам напрямую
    if request.url.path.startswith("/static/host.html") and not is_local(request):
        return JSONResponse({"error": "только с ноутбука ведущего"}, status_code=403)
    return await call_next(request)

players_ws: dict[str, WebSocket] = {}   # token -> соединение студента
host_ws: set[WebSocket] = set()         # экраны ведущего
run_task: asyncio.Task | None = None
last_csv: Path | None = None            # последний сохранённый CSV (кнопка «Скачать»)
bg_tasks: set[asyncio.Task] = set()     # держим ссылки, чтобы задачи не пропадали
drop_gen: dict[str, int] = {}           # token -> поколение таймера выхода из лобби
state_lock = asyncio.Lock()             # старт, сброс, кик и вход не пересекаются


def spawn(coro) -> asyncio.Task:
    t = asyncio.create_task(coro)
    bg_tasks.add(t)
    t.add_done_callback(bg_tasks.discard)
    return t


def local_ip() -> str:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))  # пакет не отправляется, просто узнаём свой IP
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def public_url() -> str:
    # если поднял cloudflared/ngrok: PUBLIC_URL=https://xxx.trycloudflare.com python server.py
    # IP кэшируем: иначе сбой сети посреди лобби подменяет QR на 127.0.0.1
    global _url_cache
    env = (os.environ.get("PUBLIC_URL") or "").strip()
    if env:
        return env
    if _url_cache is None:
        ip = local_ip()
        url = f"http://{ip}:{PORT}"
        if ip == "127.0.0.1":
            return url          # сети нет: не запоминаем, попробуем снова позже
        _url_cache = url
    return _url_cache


_url_cache: str | None = None


def is_local(conn) -> bool:
    """Ведущего пускаем только с самого ноута. Через туннель (cloudflared) заходят
    тоже с 127.0.0.1, поэтому отсекаем запросы с прокси-заголовками."""
    if conn.client is None or conn.client.host not in ("127.0.0.1", "::1"):
        return False
    h = conn.headers
    return not any(k in h for k in ("cf-connecting-ip", "x-forwarded-for", "x-real-ip"))


# ---------- отправка ----------
SEND_TIMEOUT = 5


async def send(ws, event, data):
    try:
        await asyncio.wait_for(
            ws.send_json({"event": event, "data": data}),
            timeout=SEND_TIMEOUT,
        )
    except Exception:
        pass


async def to_hosts(event, data):
    sends = [send(ws, event, data) for ws in list(host_ws)]
    if sends:
        await asyncio.gather(*sends, return_exceptions=True)


def lobby_payload():
    return dict(names=[p.name for p in game.players.values()],
                title=game.title, url=public_url())


async def lobby_update():
    # вызывать только с уже взятым state_lock.
    # иначе лобби может уехать клиентам позже события «вопрос» и экран ведущего откатится
    if game.phase == "lobby":
        await to_hosts("lobby", lobby_payload())


async def host_state(ws):
    """Текущее состояние для ведущего (открыл или обновил /host посреди игры)."""
    async with state_lock:
        await _host_state_locked(ws)
        if game.paused:
            await send(ws, "paused", game.pause_payload())


async def _host_state_locked(ws):
    if game.phase == "lobby":
        await send(ws, "lobby", lobby_payload())
        return
    if game.phase == "finished":
        await send(ws, "finished", dict(leaderboard=game.leaderboard(),
                                        summary=game.summary()))
        return
    i = game.q_index
    if not 0 <= i < len(game.questions):
        await send(ws, "lobby", lobby_payload())
        return
    q = game.questions[i]
    if game.phase == "question":
        left = max(0.1, game.question_left())
        await send(ws, "question", dict(index=i, total=len(game.questions),
                                        text=q["text"], seconds=round(left, 1)))
        return
    # варианты уже на экране: текст вопроса нужен, таймер чтения не запускаем
    await send(ws, "question", dict(index=i, total=len(game.questions),
                                    text=q["text"], seconds=0))
    if game.phase == "answering":
        left = max(0.1, game.answer_left())
        await send(ws, "answering", dict(index=i, text=q["text"], options=q["options"],
                                         seconds=round(left, 1)))
        done = sum(i in p.answers for p in game.players.values())
        await send(ws, "answered", dict(count=done, total=len(game.players)))
    elif game.phase == "results":
        await send(ws, "answering", dict(index=i, text=q["text"], options=q["options"],
                                         seconds=0))
        await send(ws, "results", dict(index=i, correct=q["correct"], stats=game.stats(i),
                                       fastest=game.fastest(i),
                                       leaderboard=game.leaderboard()[:5]))


async def emit(event, data):
    # файл пишем до любых await: сброс игры иначе может отменить рассылку и потерять CSV
    if event == "finished":
        try:
            save_csv()
        except Exception:
            traceback.print_exc()
    try:
        sends = []
        if event in ("results", "finished"):
            for token, ws in list(players_ws.items()):
                p = game.players.get(token)
                if p is None:
                    continue
                if event == "results":
                    i = data.get("index", game.q_index)
                    q = game.questions[i]
                    payload = {
                        "index": i,
                        "correct": data["correct"],
                        "correct_text": q["options"][data["correct"]],
                        "you": p.answers.get(i),
                    }
                else:
                    payload = {}
                sends.append(send(ws, event, payload))
        else:
            for ws in list(players_ws.values()):
                sends.append(send(ws, event, data))
        for ws in list(host_ws):
            sends.append(send(ws, event, data))
        if sends:
            await asyncio.gather(*sends, return_exceptions=True)
    except Exception:
        traceback.print_exc()  # игра продолжается, ошибка видна в терминале


game = Game(str(BASE / "questions.json"), emit=emit)


async def run_game(current: Game):
    try:
        await current.run()
    except asyncio.CancelledError:
        raise
    except Exception:
        traceback.print_exc()


def safe(s: str) -> str:
    # защита от формул в Excel/LibreOffice (имя вроде =1+1) и от переноса строки в CSV
    s = str(s).replace("\r", " ").replace("\n", " ").replace("\t", " ")
    return "'" + s if s[:1] in ("=", "+", "-", "@") else s


def save_csv():
    global last_csv
    n = len(game.questions)
    path = BASE / "results" / f"{time.strftime('%Y%m%d-%H%M%S')}.csv"
    path.parent.mkdir(exist_ok=True)
    if path.exists():
        path = path.with_name(f"{path.stem}-{time.time_ns() % 100000}.csv")
    tmp = path.with_suffix(".csv.tmp")
    with open(tmp, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["place", "name", "score", "right", "blurs"] + [f"Q{i+1}" for i in range(n)])
        for place, p in enumerate(game.ranked(), 1):
            row = []
            for i in range(n):
                a = p.answers.get(i)
                row.append("-" if not a else ("ok " if a["correct"] else "x ") + f"{a['time']}s")
            right = p.right if hasattr(p, "right") else sum(
                a["correct"] for a in p.answers.values()
            )
            w.writerow([place, safe(p.name), p.score, right, p.blurs] + row)
    tmp.replace(path)
    last_csv = path
    print("Результаты сохранены:", path)


async def send_state(ws, token):
    """Состояние для вернувшегося (после обновления страницы) студента.
    Вызывать с уже взятым state_lock."""
    p = game.players.get(token)
    if p is None:
        await send(ws, "join_error", {"reason": "Сессия не найдена, введи имя заново"})
        return
    if game.phase == "lobby":
        await send(ws, "lobby", {})
        return
    if game.phase not in ("question", "answering", "results", "finished"):
        await send(ws, "wait", dict(phase=game.phase))
        return
    if game.phase != "finished" and not 0 <= game.q_index < len(game.questions):
        await send(ws, "wait", dict(phase=game.phase))
        return
    if game.phase == "question":
        q = game.questions[game.q_index]
        left = max(0.1, game.question_left())
        await send(ws, "question", dict(index=game.q_index, total=len(game.questions),
                                        text=q["text"], seconds=round(left, 1)))
    elif game.phase == "answering":
        q = game.questions[game.q_index]
        left = max(0.1, game.answer_left())
        a = p.answers.get(game.q_index)
        await send(ws, "answering", dict(text=q["text"], options=q["options"],
                                         seconds=round(left, 1),
                                         index=game.q_index, total=len(game.questions),
                                         answered=a is not None,
                                         **({} if a is None else {"choice": a["choice"]})))
    elif game.phase == "results":
        # вернулся во время показа результата: показываем его, а не «подожди»
        q = game.questions[game.q_index]
        await send(ws, "results", {"index": game.q_index,
                                   "correct": q["correct"],
                                   "correct_text": q["options"][q["correct"]],
                                   "you": p.answers.get(game.q_index)})
    else:
        await send(ws, "finished", {})


async def drop_later(token, gen):
    """В лобби убираем вышедшего только если он не вернулся за GRACE секунд.
    gen отсекает старый таймер: повторный выход или возврат его отменяет."""
    try:
        await asyncio.sleep(GRACE)
    except asyncio.CancelledError:
        return
    async with state_lock:
        if drop_gen.get(token) != gen:
            return
        if game.phase == "lobby" and token not in players_ws and token in game.players:
            game.players.pop(token, None)
            await lobby_update()


def schedule_drop(token):
    gen = drop_gen.get(token, 0) + 1
    drop_gen[token] = gen
    spawn(drop_later(token, gen))


def invalidate_drop(token):
    if token in drop_gen:
        drop_gen[token] += 1


def joined_payload(token):
    p = game.players[token]
    return {"token": token, "name": p.name, "title": game.title}


async def stop_game():
    """Дождаться отмены раунда, прежде чем подменять game.
    Иначе старый run() ещё шлёт события уже в новую игру."""
    global run_task
    task = run_task
    run_task = None
    if not task:
        return
    if not task.done():
        task.cancel()
    await asyncio.wait({task})
    try:
        task.result()
    except (asyncio.CancelledError, Exception):
        pass


async def try_start():
    """Один старт, даже если открыто два экрана ведущего."""
    global run_task
    async with state_lock:
        running = run_task is not None and not run_task.done()
        if game.phase != "lobby" or not game.players or running:
            return
        run_task = asyncio.create_task(run_game(game))


async def kick_player(name):
    if not isinstance(name, str):
        return
    async with state_lock:
        if game.phase != "lobby":
            return
        tk = next((k for k, p in game.players.items() if p.name == name), None)
        if not tk:
            return
        invalidate_drop(tk)
        game.players.pop(tk, None)
        kws = players_ws.pop(tk, None)
        if kws:
            await send(kws, "reset", {})
        await lobby_update()


async def host_control(action):
    """Пауза, продолжить, пропустить фазу. Под замком: reset не подменит game на полпути."""
    async with state_lock:
        if action == "pause":
            await game.pause()
        elif action == "resume":
            await game.resume()
        elif action == "skip":
            await game.skip()


async def apply_reset():
    """Новая игра только после полной остановки старой. Битый questions.json игру не трогает."""
    global game
    async with state_lock:
        try:
            new_game = Game(str(BASE / "questions.json"), emit=emit)
        except Exception:
            traceback.print_exc()
            return
        await stop_game()
        sockets = list(players_ws.values())
        players_ws.clear()
        drop_gen.clear()
        game = new_game
        if sockets:
            await asyncio.gather(
                *(send(pws, "reset", {}) for pws in sockets),
                return_exceptions=True,
            )
        await lobby_update()


# ---------- страницы ----------
@app.get("/")
async def player_page():
    return FileResponse(BASE / "static" / "player.html")


@app.get("/host")
async def host_page(request: Request):
    if not is_local(request):
        return JSONResponse({"error": "только с ноутбука ведущего"}, status_code=403)
    return FileResponse(BASE / "static" / "host.html")


@app.get("/qr.svg")
async def qr_svg():
    img = qrcode.make(public_url(), image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    return Response(buf.getvalue(), media_type="image/svg+xml")


@app.get("/results.csv")
async def results_csv(request: Request):
    if not is_local(request):
        return JSONResponse({"error": "только с ноутбука ведущего"}, status_code=403)
    if last_csv is None or not last_csv.exists():
        return JSONResponse({"error": "результатов пока нет"}, status_code=404)
    return FileResponse(last_csv, media_type="text/csv; charset=utf-8", filename=last_csv.name)


# ---------- WebSocket студента ----------
@app.websocket("/ws/player")
async def ws_player(ws: WebSocket):
    await ws.accept()
    token = None
    try:
        while True:
            try:
                msg = await ws.receive_json()
            except json.JSONDecodeError:
                continue
            if not isinstance(msg, dict):
                continue
            t = msg.get("type")

            if t == "ping":
                continue

            if t == "join":
                async with state_lock:
                    if token in game.players:
                        continue  # уже вошёл с этого соединения (двойной клик)
                    raw = msg.get("name", "")
                    new, reason = game.join(raw if isinstance(raw, str) else "")
                    if not new:
                        await send(ws, "join_error",
                                   {"reason": reason or "Не удалось войти"})
                        continue
                    token = new
                    players_ws[token] = ws
                    await send(ws, "joined", joined_payload(token))
                    await lobby_update()

            elif t == "rejoin":
                tk = msg.get("token")
                async with state_lock:
                    if not isinstance(tk, str) or tk not in game.players:
                        await send(ws, "join_error",
                                   {"reason": "Сессия не найдена, введи имя заново"})
                        continue
                    token = tk
                    invalidate_drop(token)
                    players_ws[token] = ws
                    await send(ws, "joined", joined_payload(token))
                    await send_state(ws, token)
                    if game.paused:
                        await send(ws, "paused", game.pause_payload())
                    await lobby_update()

            elif t == "answer" and token:
                raw_choice = msg.get("choice")
                async with state_lock:
                    if isinstance(raw_choice, bool) or not isinstance(raw_choice, int):
                        await send(ws, "answer_ack", {"ok": False})
                        continue
                    ok = game.submit(token, raw_choice)
                    if ok:
                        done = sum(game.q_index in p.answers for p in game.players.values())
                        total = len(game.players)
                    await send(ws, "answer_ack", {"ok": ok})
                    if ok:
                        await to_hosts("answered", dict(count=done, total=total))

            elif t == "blur" and token:
                async with state_lock:
                    p = game.players.get(token)
                    if (p is not None and not game.paused
                            and game.phase in ("question", "answering") and p.blurs < 99):
                        p.blurs += 1

    except WebSocketDisconnect:
        pass
    except Exception:
        traceback.print_exc()
    finally:
        if token:
            async with state_lock:
                if players_ws.get(token) is ws:
                    del players_ws[token]
                    if game.phase == "lobby":
                        schedule_drop(token)


# ---------- WebSocket ведущего ----------
@app.websocket("/ws/host")
async def ws_host(ws: WebSocket):
    if not is_local(ws):
        await ws.close(code=1008)
        return
    await ws.accept()
    host_ws.add(ws)
    try:
        await host_state(ws)
        while True:
            try:
                msg = await ws.receive_json()
            except json.JSONDecodeError:
                continue
            if not isinstance(msg, dict):
                continue
            t = msg.get("type")
            if t == "ping":
                continue
            if t == "start":
                await try_start()
            elif t == "kick":
                await kick_player(msg.get("name"))
            elif t in ("pause", "resume", "skip"):
                await host_control(t)
            elif t == "reset":
                await apply_reset()
    except WebSocketDisconnect:
        pass
    except Exception:
        traceback.print_exc()
    finally:
        host_ws.discard(ws)


if __name__ == "__main__":
    url = public_url()
    print(f"\nСтуденты заходят сюда: {url}\nВедущий: http://localhost:{PORT}/host\n")
    qr = qrcode.QRCode()
    qr.add_data(url)
    qr.print_ascii(invert=True)
    uvicorn.run(app, host="0.0.0.0", port=PORT)