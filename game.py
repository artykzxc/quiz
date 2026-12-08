import asyncio, json, math, random, time, uuid
from dataclasses import dataclass, field
from typing import Awaitable, Callable

RESULT_TIME = 5  # показ результатов вопроса

PHASE_LOBBY = "lobby"
PHASE_QUESTION = "question"
PHASE_ANSWERING = "answering"
PHASE_RESULTS = "results"
PHASE_FINISHED = "finished"
RUNNING_PHASES = (PHASE_QUESTION, PHASE_ANSWERING, PHASE_RESULTS)

Emit = Callable[[str, dict], Awaitable[None]]


def _num(value, default: float) -> float:
    # ноль, NaN и мусор в settings не должны ронять игру или делить на ноль
    try:
        value = float(value)
    except (TypeError, ValueError):
        return float(default)
    if not math.isfinite(value) or value <= 0:
        return float(default)
    return value


def _clean_name(raw: str) -> str:
    name = "".join(ch for ch in raw if ch.isprintable())
    return " ".join(name.split())[:20]


@dataclass
class Player:
    name: str
    token: str
    score: int = 0
    blurs: int = 0
    answers: dict[int, dict] = field(default_factory=dict)

    @property
    def right(self) -> int:
        return sum(1 for a in self.answers.values() if a["correct"])


class Game:
    def __init__(self, path: str = "questions.json", emit: Emit | None = None):
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            raise ValueError("questions.json: корень должен быть объектом")

        title = data.get("title", "Тест")
        self.title = str(title).strip()[:80] or "Тест"

        s = data.get("settings") or {}
        if not isinstance(s, dict):
            raise ValueError("questions.json: settings должен быть объектом")

        self.show_time = _num(s.get("question_time", 5), 5)
        self.answer_time = _num(s.get("answer_time", 20), 20)
        self.points_correct = int(round(_num(s.get("points_correct", 1000), 1000)))
        self.speed_bonus = bool(s.get("speed_bonus", True))
        self.shuffle = bool(s.get("shuffle_options", True))
        self.result_time = RESULT_TIME

        raw_max = s.get("max_players")
        self.max_players: int | None = None
        if isinstance(raw_max, bool):
            raw_max = None
        if raw_max is not None:
            try:
                n = int(raw_max)
            except (TypeError, ValueError):
                n = 0
            if n > 0:
                self.max_players = min(n, 1000)

        raw_questions = data.get("questions")
        if not isinstance(raw_questions, list):
            raise ValueError("questions.json: questions должен быть списком")

        self.questions: list[dict] = []
        for n, q in enumerate(raw_questions, 1):
            self.questions.append(self._parse_question(n, q))

        if not self.questions:
            raise ValueError("questions.json: нет ни одного вопроса")

        self.players: dict[str, Player] = {}
        self.phase = PHASE_LOBBY
        self.q_index = -1
        self.question_started = 0.0
        self.answer_started = 0.0
        self.answer_deadline = 0.0
        self.emit = emit or self._noop
        self.paused = False
        self._pause_started = 0.0
        self._skip = False

    def _option_label(self, item) -> str | None:
        if isinstance(item, bool) or item is None:
            return None
        if isinstance(item, str):
            label = item.strip()
        elif isinstance(item, int):
            label = str(item)
        elif isinstance(item, float):
            if not math.isfinite(item):
                return None
            label = str(int(item)) if item.is_integer() else str(item)
        else:
            return None
        if not label:
            return None
        return label[:300]

    def _correct_index(self, correct, n_options: int) -> int | None:
        if isinstance(correct, bool) or not isinstance(correct, (int, float)):
            return None
        if isinstance(correct, float):
            if not math.isfinite(correct) or not correct.is_integer():
                return None
        idx = int(correct)
        if 0 <= idx < n_options:
            return idx
        return None

    def _parse_question(self, n: int, q) -> dict:
        if not isinstance(q, dict):
            raise ValueError(f"questions.json: вопрос №{n} должен быть объектом")

        text = q.get("question")
        if not isinstance(text, str) or not text.strip():
            alt = q.get("text")
            text = alt if isinstance(alt, str) else ""
        text = text.strip()
        raw_options = q.get("options")
        correct = q.get("correct")

        if not isinstance(raw_options, list) or len(raw_options) < 2 or not text:
            raise ValueError(
                f"questions.json: вопрос №{n} некорректен "
                "(нужны текст, минимум 2 варианта и correct внутри списка вариантов)"
            )

        options: list[str] = []
        for item in raw_options:
            label = self._option_label(item)
            if label is None:
                raise ValueError(
                    f"questions.json: вопрос №{n} некорректен "
                    "(пустой или некорректный вариант — индекс correct сбился бы)"
                )
            options.append(label)

        correct_i = self._correct_index(correct, len(options))
        if correct_i is None:
            raise ValueError(
                f"questions.json: вопрос №{n} некорректен "
                "(нужны текст, минимум 2 варианта и correct внутри списка вариантов)"
            )

        # перемешиваем варианты, но не трогаем пары (True/False).
        # индекс правильного, а не текст: одинаковые подписи не сбивают ответ.
        # у вопроса можно поставить "shuffle": false и оставить свой порядок
        do_shuffle = self.shuffle if "shuffle" not in q else bool(q.get("shuffle"))
        if do_shuffle and len(options) > 2:
            order = list(range(len(options)))
            random.shuffle(order)
            options = [options[i] for i in order]
            correct_i = order.index(correct_i)

        return dict(text=text[:500], options=options, correct=correct_i)

    # ---------- управление ведущим: пауза и пропуск ----------
    def _now(self) -> float:
        # во время паузы время «стоит» на моменте её начала
        return self._pause_started if self.paused else time.monotonic()

    def question_left(self) -> float:
        return max(0.0, self.show_time - (self._now() - self.question_started))

    def answer_left(self) -> float:
        return max(0.0, self.answer_time - (self._now() - self.answer_started))

    def phase_left(self) -> float:
        if self.phase == PHASE_QUESTION:
            return self.question_left()
        if self.phase == PHASE_ANSWERING:
            return self.answer_left()
        return 0.0

    def phase_total(self) -> float:
        if self.phase == PHASE_QUESTION:
            return self.show_time
        if self.phase == PHASE_ANSWERING:
            return self.answer_time
        return 0.0

    def pause_payload(self) -> dict:
        return dict(phase=self.phase, left=round(self.phase_left(), 1),
                    total=self.phase_total())

    async def pause(self) -> bool:
        if self.paused or self.phase not in RUNNING_PHASES:
            return False
        self.paused = True
        self._pause_started = time.monotonic()
        await self.emit("paused", self.pause_payload())
        return True

    async def resume(self) -> bool:
        if not self.paused:
            return False
        gap = time.monotonic() - self._pause_started
        self.paused = False
        # сдвигаем отсчёты на длину паузы: у студентов окно ответа не съедается
        self.question_started += gap
        self.answer_started += gap
        if math.isfinite(self.answer_deadline) and self.answer_deadline > 0:
            self.answer_deadline += gap
        await self.emit("resumed", self.pause_payload())
        return True

    async def skip(self) -> bool:
        """Закончить текущую фазу досрочно (вопрос, ответы или показ результатов)."""
        if self.phase not in RUNNING_PHASES:
            return False
        if self.paused:
            await self.resume()
        self._skip = True
        return True

    async def _wait(self, seconds: float) -> None:
        # ожидание фазы: на паузе время не идёт, пропуск прерывает ожидание
        self._skip = False
        left = float(seconds)
        last = time.monotonic()
        while left > 0 and not self._skip:
            await asyncio.sleep(0.1 if self.paused else min(0.05, left))
            now = time.monotonic()
            if not self.paused:
                left -= now - last
            last = now

    async def _noop(self, event: str, data: dict) -> None:
        return None

    def join(self, name: str) -> tuple[str | None, str | None]:
        """(token, error). error — текст для студента, token is None если не пустили."""
        name = _clean_name(name if isinstance(name, str) else "")
        if not name:
            return None, "Введи имя"
        if self.phase != PHASE_LOBBY:
            return None, "Игра уже идёт"
        if self.max_players is not None and len(self.players) >= self.max_players:
            return None, "Лобби заполнено"
        if any(p.name.lower() == name.lower() for p in self.players.values()):
            return None, "Это имя уже занято"
        token = uuid.uuid4().hex
        self.players[token] = Player(name, token)
        return token, None

    def _points_for(self, elapsed: float) -> int:
        if not self.speed_bonus:
            return self.points_correct
        # максимум за мгновенный ответ, половина если в последнюю секунду.
        # запас +0.3 с на сеть может увести формулу в минус — очки не отнимаем
        window = self.answer_time or 1
        return max(0, round(self.points_correct * (1 - elapsed / window / 2)))

    def submit(self, token: str, choice: int) -> bool:
        p = self.players.get(token)
        if not p or self.paused or self.phase != PHASE_ANSWERING or self.q_index in p.answers:
            return False
        if not 0 <= self.q_index < len(self.questions):
            return False
        options = self.questions[self.q_index]["options"]
        if not isinstance(choice, int) or isinstance(choice, bool):
            return False
        if not 0 <= choice < len(options):
            return False
        now = time.monotonic()
        # пока идёт рассылка, дедлайн бесконечный: ответ не опаздывает и берёт полный балл
        if now > self.answer_deadline:
            return False
        if math.isinf(self.answer_deadline):
            elapsed = 0.0
        else:
            elapsed = max(0.0, now - self.answer_started)
            if elapsed > self.answer_time + 0.3:  # запас на задержку сети
                return False
        correct = choice == self.questions[self.q_index]["correct"]
        points = self._points_for(elapsed) if correct else 0
        p.score += points
        p.answers[self.q_index] = dict(
            choice=choice, correct=correct, time=round(elapsed, 2), points=points
        )
        return True

    def stats(self, i: int) -> list[int]:
        if not 0 <= i < len(self.questions):
            return []
        counts = [0] * len(self.questions[i]["options"])
        for p in self.players.values():
            a = p.answers.get(i)
            if a and 0 <= a["choice"] < len(counts):
                counts[a["choice"]] += 1
        return counts

    def fastest(self, i: int) -> dict | None:
        """Самый быстрый верный ответ на вопрос i (для экрана ведущего)."""
        best = None
        for p in self.players.values():
            a = p.answers.get(i)
            if a and a["correct"] and (best is None or a["time"] < best["time"]):
                best = dict(name=p.name, time=a["time"])
        return best

    def summary(self) -> dict:
        """Итоги теста для ведущего: точность, самый сложный и лёгкий вопрос, рекорд скорости."""
        per_q = []
        for i, q in enumerate(self.questions):
            given = [p.answers[i] for p in self.players.values() if i in p.answers]
            right = sum(1 for a in given if a["correct"])
            per_q.append(dict(
                index=i, text=q["text"], answered=len(given), right=right,
                pct=round(right / len(given) * 100) if given else None,
            ))
        graded = [q for q in per_q if q["pct"] is not None]
        hardest = min(graded, key=lambda q: (q["pct"], -q["answered"]), default=None)
        easiest = max(graded, key=lambda q: (q["pct"], q["answered"]), default=None)

        record = None
        for p in self.players.values():
            for i, a in p.answers.items():
                if a["correct"] and (record is None or a["time"] < record["time"]):
                    record = dict(name=p.name, time=a["time"], index=i)

        total = sum(q["answered"] for q in per_q)
        right_all = sum(q["right"] for q in per_q)
        return dict(
            players=len(self.players),
            accuracy=round(right_all / total * 100) if total else None,
            hardest=hardest,
            easiest=easiest,
            fastest=record,
            per_question=[dict(index=q["index"], pct=q["pct"]) for q in per_q],
        )

    def ranked(self) -> list[Player]:
        # больше очков выше; при равенстве выше тот, кто быстрее отвечал на верные
        def key(p: Player):
            times = [a["time"] for a in p.answers.values() if a["correct"]]
            avg = sum(times) / len(times) if times else float("inf")
            return (-p.score, avg, p.name.lower())

        return sorted(self.players.values(), key=key)

    def leaderboard(self) -> list[dict]:
        return [
            dict(place=n, name=p.name, score=p.score, right=p.right)
            for n, p in enumerate(self.ranked(), 1)
        ]

    async def run(self) -> None:
        for i, q in enumerate(self.questions):
            self.q_index = i
            self.phase = PHASE_QUESTION
            self.question_started = time.monotonic()
            await self.emit(
                "question",
                dict(
                    index=i,
                    total=len(self.questions),
                    text=q["text"],
                    seconds=self.show_time,
                ),
            )
            await self._wait(self.show_time)

            self.phase = PHASE_ANSWERING
            # дедлайн откроется по-настоящему, когда рассылка закончится
            self.answer_started = time.monotonic()
            self.answer_deadline = float("inf")
            await self.emit(
                "answering",
                dict(
                    index=i,
                    total=len(self.questions),
                    text=q["text"],
                    options=q["options"],
                    seconds=self.answer_time,
                ),
            )
            self.answer_started = time.monotonic()
            self.answer_deadline = self.answer_started + self.answer_time + 0.3
            await self._wait(self.answer_time + 0.3)  # запас на лаги сети

            self.phase = PHASE_RESULTS
            self.answer_deadline = 0.0
            await self.emit(
                "results",
                dict(
                    index=i,
                    correct=q["correct"],
                    stats=self.stats(i),
                    fastest=self.fastest(i),
                    leaderboard=self.leaderboard()[:5],
                ),
            )
            await self._wait(self.result_time)

        self.phase = PHASE_FINISHED
        await self.emit(
            "finished",
            dict(leaderboard=self.leaderboard(), summary=self.summary()),
        )


# ---------- тест: python game.py ----------
if __name__ == "__main__":

    async def show(event, data):
        print(event, data)

    async def main():
        g = Game(emit=show)
        g.show_time, g.answer_time, g.result_time = 1, 3, 1  # быстрые таймеры только для теста
        tokens = []
        for n in ["Аня", "Бек", "Сай"]:
            token, err = g.join(n)
            if not token:
                raise SystemExit(err)
            tokens.append(token)
        task = asyncio.create_task(g.run())
        while not task.done():
            await asyncio.sleep(random.uniform(0.4, 1.2))
            for t in tokens:
                n_opts = len(g.questions[g.q_index]["options"]) if g.q_index >= 0 else 2
                g.submit(t, random.randrange(n_opts))
        print(g.leaderboard())

    asyncio.run(main())