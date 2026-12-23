/*
 * くま暦 v1.1 ロジック（純粋関数）
 * ブラウザ（window.KumaKoyomi）と Node（module.exports）の両方で読める。
 * 日付はすべて "YYYY-MM-DD" 文字列、時刻は "HH:MM" 文字列で扱う（タイムゾーン事故を避けるため）。
 */
(function (global) {
  "use strict";

  var ICONS = {
    daily: "🔁", weekly: "📅", monthly: "🗓", yearly: "🗓",
    deadline: "⏳", irregular: "🔀", final: "🎬"
  };
  var KNOWN_ICONS = ["🔁", "📅", "🗓", "⏳", "🔀", "🎬"];

  /* ---------- 日付の基礎 ---------- */
  function parseDate(s) {
    if (typeof s !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
    return { y: y, m: mo, d: d };
  }
  function daysInMonth(y, m) {
    return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function fmtDate(y, m, d) { return y + "-" + pad2(m) + "-" + pad2(d); }
  /* 日付文字列 → 通算日（1970-01-01=0）。UTC基準で計算し、ローカルTZに影響されない */
  function toSerial(s) {
    var p = parseDate(s);
    return Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86400000);
  }
  function fromSerial(n) {
    var t = new Date(n * 86400000);
    return fmtDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  function addDays(s, n) { return fromSerial(toSerial(s) + n); }
  /*
   * 表示日の前後移動（v0.6）：unit は 'day'（±1日）/ 'week'（±7日）、
   * dir は -1（前）/ +1（次）。月またぎ・年またぎは addDays が処理する。
   */
  function shiftDate(s, unit, dir) {
    return addDays(s, (unit === "week" ? 7 : 1) * (dir < 0 ? -1 : 1));
  }
  /* その日から7日分の日付（週ビューの表示範囲） */
  function weekDates(start) {
    var out = [];
    for (var i = 0; i < 7; i++) out.push(addDays(start, i));
    return out;
  }
  /*
   * 週の始まり（v0.11）：mode は 'today7'（今日から7日間、既定）/
   * 'monday'（月曜始まり）/ 'sunday'（日曜始まり）。不正値は today7。
   * weekStartFor は、その日を含む週の表示開始日を返す。
   */
  function normalizeWeekMode(mode) {
    return mode === "monday" || mode === "sunday" ? mode : "today7";
  }
  function weekStartFor(date, mode) {
    if (!parseDate(date)) return date;
    var m = normalizeWeekMode(mode);
    if (m === "monday") return addDays(date, -((weekday(date) + 6) % 7));
    if (m === "sunday") return addDays(date, -weekday(date));
    return date;
  }
  /* b - a の日数 */
  function diffDays(a, b) { return toSerial(b) - toSerial(a); }
  function weekday(s) { /* 0=日 */
    return new Date(toSerial(s) * 86400000).getUTCDay();
  }
  function todayStr(now) {
    var t = now || new Date();
    return fmtDate(t.getFullYear(), t.getMonth() + 1, t.getDate());
  }

  /* ---------- アイコン ---------- */
  function iconFor(ev) {
    if (ev.kind === "deadline") return ICONS.deadline;
    if (ev.kind === "irregular") return ICONS.irregular;
    if (ev.kind === "final") return ICONS.final;
    /* auto: 繰り返しから決める。繰り返しなしはアイコンなし */
    return ICONS[ev.repeat] || "";
  }

  /* ---------- 種類と色（v0.2） ----------
   * 文字の色で内容が分かるよう、6種にそれぞれ色を割り当てる。
   * 全色、白地 #FFFFFF とくまカラー地 #F0DCBC の両方でコントラスト4.5:1以上
   * （計算確認済み。最弱は monthly #1B6B3A on #F0DCBC = 4.88:1）。
   * 毎年は毎月と同じ 🗓・同じ色。単発auto（アイコンなし）は通常の文字色。 */
  var KIND_COLORS = {
    daily: "#8C4A12",     /* 🔁 毎日：茶 */
    weekly: "#1256A0",    /* 📅 毎週：青 */
    monthly: "#1B6B3A",   /* 🗓 毎月・毎年：緑 */
    irregular: "#6A1B9A", /* 🔀 不定期：紫 */
    deadline: "#B71C1C",  /* ⏳ 期限：赤 */
    final: "#AD1457",     /* 🎬 最終：桃 */
    none: "#3A352D"       /* 単発：通常色 */
  };
  function kindKeyFor(ev) {
    if (ev.kind === "deadline") return "deadline";
    if (ev.kind === "irregular") return "irregular";
    if (ev.kind === "final") return "final";
    if (ev.repeat === "daily") return "daily";
    if (ev.repeat === "weekly") return "weekly";
    if (ev.repeat === "monthly" || ev.repeat === "yearly") return "monthly";
    return "none";
  }
  /*
   * 予定ごとの色（v0.5）：ev.color は 'auto'（既定、種類の色）または色キー。
   * 選べる色は種類色と同じ7色だけ（コントラスト確認済みの色のみ）。
   * フィールドなし・不正値は auto として扱う（既存データ互換）。
   */
  var EVENT_COLORS = {
    brown: "#8C4A12",  /* 茶（毎日と同じ） */
    blue: "#1256A0",   /* 青（毎週と同じ） */
    green: "#1B6B3A",  /* 緑（毎月と同じ） */
    purple: "#6A1B9A", /* 紫（不定期と同じ） */
    red: "#B71C1C",    /* 赤（期限と同じ） */
    pink: "#AD1457",   /* 桃（最終と同じ） */
    normal: "#3A352D"  /* 通常（単発と同じ） */
  };
  function colorKeyFor(ev) {
    return ev && Object.prototype.hasOwnProperty.call(EVENT_COLORS, ev.color)
      ? ev.color : "auto";
  }
  function colorFor(ev) {
    var key = colorKeyFor(ev);
    return key === "auto" ? KIND_COLORS[kindKeyFor(ev)] : EVENT_COLORS[key];
  }
  /* 月カレンダーの丸：その日の発生分の色を最大5つまで（6件以上は5つで止める） */
  function dotsFor(occurrences, max, groupColors) {
    var limit = max == null ? 5 : max;
    return (occurrences || []).slice(0, limit).map(function (occ) {
      return effectiveColorFor(occ.event, groupColors);
    });
  }
  /*
   * 月カレンダーの丸の状態（v0.18）：色＋済みかどうか。
   * 済んだ分の丸は薄く表示する（全部済んだ日は丸が全部薄い）。
   */
  function dotStatesFor(occurrences, doneList, max, groupColors) {
    var limit = max == null ? 5 : max;
    return (occurrences || []).slice(0, limit).map(function (occ) {
      return {
        color: effectiveColorFor(occ.event, groupColors),
        done: isDone(doneList, occ.event.id, occ.occDate || occ.date)
      };
    });
  }


  /* ---------- グループ・仮／確定・参加・更新者（v1.1） ----------
   * group：グループ名（自由入力、任意。空ならグループなし）。
   * status：'confirmed'（確定、既定）/ 'tentative'（仮）。
   * participation：''（未選択、既定）/ 'yes'（参加）/ 'no'（不参加）/ 'maybe'（確認中）。
   * updatedBy / updatedAt：最後に更新した人と時刻（updatedAt は ISO 文字列、UTC）。
   * uid：.ics の UID（受け取った変更を同じ予定として見分けるため。任意）。
   * どれも任意項目で、フィールドなし・不正値は既定値として扱う（既存データ互換）。
   *
   * 色の優先順位（v1.1で決定）：
   *   1. 予定ごとの色指定（ev.color が auto 以外）… その予定だけの明示指定が最優先
   *   2. グループの色（groupColors[グループ名]）… グループごとに固定
   *   3. 種類の色（従来どおり）
   * グループ色に選べるのは EVENT_COLORS の7色だけ（コントラスト確認済みの色のみ）。
   * グループ色の設定（groupColors）と表示・非表示（hiddenGroups）は
   * 予定データとは別に端末の中だけに持つ（表示設定。settings に保存）。 */
  function groupOf(ev) {
    return ev && typeof ev.group === "string" ? ev.group.trim() : "";
  }
  function statusOf(ev) {
    return ev && ev.status === "tentative" ? "tentative" : "confirmed";
  }
  function participationOf(ev) {
    var v = ev && ev.participation;
    return v === "yes" || v === "no" || v === "maybe" ? v : "";
  }
  var PARTICIPATION_LABELS = { yes: "参加", no: "不参加", maybe: "確認中" };
  function participationLabel(ev) {
    return PARTICIPATION_LABELS[participationOf(ev)] || "";
  }
  function statusLabel(ev) {
    return statusOf(ev) === "tentative" ? "仮" : "確定";
  }
  function updatedByOf(ev) {
    return ev && typeof ev.updatedBy === "string" ? ev.updatedBy.trim() : "";
  }
  /* updatedAt（ISO文字列）→ ミリ秒。読めなければ null */
  function updatedAtMs(ev) {
    if (!ev || typeof ev.updatedAt !== "string" || !ev.updatedAt) return null;
    var t = Date.parse(ev.updatedAt);
    return isNaN(t) ? null : t;
  }
  /* 「更新：名前 12月23日 14:20」（日本時間）。名前がなければ時刻だけ。
     どちらもなければ ""。 */
  function updatedLabel(ev) {
    var by = updatedByOf(ev);
    var ms = updatedAtMs(ev);
    if (!by && ms === null) return "";
    var when = "";
    if (ms !== null) {
      var jst = new Date(ms + 9 * 3600000);
      when = (jst.getUTCMonth() + 1) + "月" + jst.getUTCDate() + "日 " +
        pad2(jst.getUTCHours()) + ":" + pad2(jst.getUTCMinutes());
    }
    return "更新：" + [by, when].filter(Boolean).join(" ");
  }
  /* 手動編集の記録：更新者名（空なら時刻だけ）と時刻を付けたコピーを返す */
  function touchEvent(ev, name, now) {
    var copy = {};
    Object.keys(ev || {}).forEach(function (k) { copy[k] = ev[k]; });
    copy.updatedBy = typeof name === "string" ? name.trim() : "";
    copy.updatedAt = (now || new Date()).toISOString();
    return copy;
  }
  /*
   * 旧形式データの補完（v1.1）：新項目がなければ既定値を入れ、
   * 一時項目（groupColor など _ や取り込み専用）は取り除いたコピーを返す。
   * 既存の項目はそのまま残す（データが消えない）。
   */
  function normalizeEvent(ev) {
    var copy = {};
    Object.keys(ev || {}).forEach(function (k) {
      if (k === "groupColor" || k.charAt(0) === "_") return;
      copy[k] = ev[k];
    });
    copy.group = groupOf(copy);
    copy.status = statusOf(copy);
    copy.participation = participationOf(copy);
    copy.updatedBy = updatedByOf(copy);
    copy.updatedAt = updatedAtMs(copy) === null ? "" : copy.updatedAt;
    copy.uid = typeof copy.uid === "string" ? copy.uid.trim() : "";
    return copy;
  }
  /* グループ色の設定を正規化：{グループ名: 色キー}。不正な色キーは落とす */
  function normalizeGroupColors(obj) {
    var out = {};
    if (!obj || typeof obj !== "object") return out;
    Object.keys(obj).forEach(function (name) {
      var key = String(name).trim();
      if (key && Object.prototype.hasOwnProperty.call(EVENT_COLORS, obj[name])) {
        out[key] = obj[name];
      }
    });
    return out;
  }
  function normalizeHiddenGroups(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (name) {
      var key = typeof name === "string" ? name.trim() : "";
      if (key && !seen[key]) { seen[key] = true; out.push(key); }
    });
    return out;
  }
  /* 予定一覧からグループ一覧 [{name, count}]（名前順） */
  function groupsOf(events) {
    var counts = {};
    (events || []).forEach(function (ev) {
      var g = groupOf(ev);
      if (g) counts[g] = (counts[g] || 0) + 1;
    });
    return Object.keys(counts).sort().map(function (name) {
      return { name: name, count: counts[name] };
    });
  }
  function groupColorKeyFor(ev, groupColors) {
    var g = groupOf(ev);
    if (!g) return "";
    var colors = normalizeGroupColors(groupColors);
    return colors[g] || "";
  }
  /* 実効色：予定ごとの色指定 ＞ グループ色 ＞ 種類の色（上の優先順位） */
  function effectiveColorFor(ev, groupColors) {
    var key = colorKeyFor(ev);
    if (key !== "auto") return EVENT_COLORS[key];
    var gk = groupColorKeyFor(ev, groupColors);
    if (gk) return EVENT_COLORS[gk];
    return KIND_COLORS[kindKeyFor(ev)];
  }
  function isGroupHidden(ev, hiddenGroups) {
    var g = groupOf(ev);
    return !!g && normalizeHiddenGroups(hiddenGroups).indexOf(g) >= 0;
  }
  /* 表示対象だけに絞る（グループなしは常に出る） */
  function visibleEvents(events, hiddenGroups) {
    var hidden = normalizeHiddenGroups(hiddenGroups);
    if (!hidden.length) return (events || []).slice();
    return (events || []).filter(function (ev) {
      return hidden.indexOf(groupOf(ev)) < 0;
    });
  }
  /*
   * 受け取った.icsのグループ色を自分の設定へ取り込む（v1.1）。
   * まだ色が決まっていないグループだけ、送り手の色を採用する。
   * 自分で決めた色は上書きしない（グループ色は自分の端末で固定）。
   */
  function mergeGroupColors(current, incomingEvents) {
    var out = normalizeGroupColors(current);
    (incomingEvents || []).forEach(function (ev) {
      var g = groupOf(ev);
      if (g && !out[g] &&
          Object.prototype.hasOwnProperty.call(EVENT_COLORS, ev.groupColor)) {
        out[g] = ev.groupColor;
      }
    });
    return out;
  }

  /* ---------- 例外日・開始終了（v0.11） ----------
   * exdates：繰り返しの「この回だけ削除」した発生日のリスト（"YYYY-MM-DD"）。
   * endDate / endTime：終了日・終了時刻（任意。空欄なら従来どおり単日・1時間）。
   * フィールドなし・不正値は未設定として扱う（既存データ互換）。 */
  function exdatesOf(ev) {
    if (!ev || !Array.isArray(ev.exdates)) return [];
    var seen = {}, out = [];
    ev.exdates.forEach(function (d) {
      if (parseDate(d) && !seen[d]) { seen[d] = true; out.push(d); }
    });
    return out.sort();
  }
  function validTime(t) {
    return typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : "";
  }
  /* 終了日（開始日より後でなければ ""＝単日扱い） */
  function endDateOf(ev) {
    if (!ev || !parseDate(ev.date) || !parseDate(ev.endDate)) return "";
    return ev.endDate > ev.date ? ev.endDate : "";
  }
  /* 何日間にまたがるか（開始日からの日数。単日は0） */
  function durationDays(ev) {
    var end = endDateOf(ev);
    return end ? diffDays(ev.date, end) : 0;
  }
  /* 例外日を1件追加した新しい予定配列を返す（元の配列・予定は変えない） */
  function addExdate(events, id, date) {
    return (events || []).map(function (ev) {
      if (ev.id !== id || !parseDate(date)) return ev;
      var list = exdatesOf(ev);
      if (list.indexOf(date) < 0) list.push(date);
      var copy = {};
      Object.keys(ev).forEach(function (k) { copy[k] = ev[k]; });
      copy.exdates = list.sort();
      return copy;
    });
  }

  /* ---------- 繰り返し展開 ---------- */
  /*
   * ev の発生日を [rangeStart, rangeEnd]（両端含む）の中で列挙する。
   * monthly は同日（31日開始で2月は28/29日に寄せる）、
   * yearly は同月同日（2/29開始は平年2/28に寄せる）。
   * repeatUntil があればその日まで（含む）。
   */
  function expandEvent(ev, rangeStart, rangeEnd) {
    var ex = {};
    exdatesOf(ev).forEach(function (d) { ex[d] = true; });
    return expandRaw(ev, rangeStart, rangeEnd).filter(function (d) { return !ex[d]; });
  }
  function expandRaw(ev, rangeStart, rangeEnd) {
    var out = [];
    var start = parseDate(ev.date);
    if (!start || !parseDate(rangeStart) || !parseDate(rangeEnd)) return out;
    var end = rangeEnd;
    if (ev.repeatUntil && parseDate(ev.repeatUntil) && ev.repeatUntil < end) end = ev.repeatUntil;
    if (end < ev.date || end < rangeStart) return out;

    var repeat = ev.repeat || "none";
    if (repeat === "none") {
      if (ev.date >= rangeStart && ev.date <= end) out.push(ev.date);
      return out;
    }
    if (repeat === "daily" || repeat === "weekly") {
      var step = repeat === "daily" ? 1 : 7;
      var first = ev.date;
      if (first < rangeStart) {
        var skip = Math.ceil(diffDays(first, rangeStart) / step);
        first = addDays(first, skip * step);
      }
      for (var d = first; d <= end; d = addDays(d, step)) out.push(d);
      return out;
    }
    if (repeat === "monthly") {
      var y = start.y, m = start.m;
      /* 表示範囲の少し前から始められるよう、開始月から素直に進める（月数は高々数百） */
      for (var i = 0; i < 1200; i++) {
        var day = Math.min(start.d, daysInMonth(y, m));
        var cur = fmtDate(y, m, day);
        if (cur > end) break;
        if (cur >= rangeStart) out.push(cur);
        m++; if (m > 12) { m = 1; y++; }
      }
      return out;
    }
    if (repeat === "yearly") {
      for (var yy = start.y; yy <= start.y + 200; yy++) {
        var dday = Math.min(start.d, daysInMonth(yy, start.m));
        var ccur = fmtDate(yy, start.m, dday);
        if (ccur > end) break;
        if (ccur >= rangeStart) out.push(ccur);
      }
      return out;
    }
    return out;
  }

  /*
   * 範囲内の全発生分 [{event, date, occDate, dayIndex, dayCount}] を
   * 日付→時刻（終日が先）順に。date は表示日、occDate は発生開始日。
   * 複数日にまたがる予定（endDate あり）は、かかる各日に1件ずつ出し、
   * dayIndex（何日目）/ dayCount（全何日間）が付く（v0.11）。
   */
  function occurrencesFor(events, rangeStart, rangeEnd) {
    var list = [];
    (events || []).forEach(function (ev) {
      var dur = durationDays(ev);
      expandEvent(ev, addDays(rangeStart, -dur), rangeEnd).forEach(function (start) {
        for (var i = 0; i <= dur; i++) {
          var date = addDays(start, i);
          if (date < rangeStart || date > rangeEnd) continue;
          list.push({ event: ev, date: date, occDate: start,
                      dayIndex: i + 1, dayCount: dur + 1 });
        }
      });
    });
    list.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      var ta = a.event.time || "", tb = b.event.time || "";
      if (ta !== tb) return ta < tb ? -1 : 1;
      if (a.dayIndex !== b.dayIndex) return a.dayIndex - b.dayIndex;
      return a.event.title < b.event.title ? -1 : 1;
    });
    return list;
  }

  /* ---------- 残り日数・お知らせ ---------- */
  /* 期限・最終の「あと○日」ラベル。過ぎていたら null */
  function remainingLabel(occDate, today) {
    var diff = diffDays(today, occDate);
    if (diff < 0) return null;
    if (diff === 0) return "今日";
    return "あと" + diff + "日";
  }
  /*
   * 期限の近さ（v0.11）：⏳期限あり・🎬最終で残り3日以内（当日含む）は
   * より強い赤＋太字で目立たせる。#8E0000 は白地・くまカラー地とも
   * コントラスト4.5:1以上（テストで計算確認）。
   */
  var URGENT_COLOR = "#8E0000";
  function isUrgent(ev, occDate, today) {
    if (!ev || (ev.kind !== "deadline" && ev.kind !== "final")) return false;
    if (!parseDate(occDate) || !parseDate(today)) return false;
    var diff = diffDays(today, occDate);
    return diff >= 0 && diff <= 3;
  }
  /* お知らせ段階。14日以内に入ったら最も近い段階名、範囲外は null */
  function noticeStage(diff) {
    if (diff < 0 || diff > 14) return null;
    if (diff === 0) return "当日";
    if (diff === 1) return "前日";
    if (diff <= 3) return "3日以内";
    if (diff <= 7) return "7日以内";
    return "14日以内";
  }
  function doneKey(eventId, date) { return eventId + "@" + date; }
  /*
   * 済みチェック（v0.18）：予定の発生分（回）ごとに「済み」を付ける。
   * 済みリストは doneKey（"予定ID@発生日"）の配列で、予定データとは別に
   * 端末の中だけに持つ（localStorage。例外日 exdates とは別管理）。
   * .ics書き出しには含めず、読み込みでも復元しない（くま暦の中だけの印）。
   * 複数日にまたがる予定は発生開始日（occDate）で1回分として扱う。
   */
  function normalizeDoneList(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (key) {
      if (typeof key !== "string") return;
      var at = key.lastIndexOf("@");
      if (at <= 0 || !parseDate(key.slice(at + 1)) || seen[key]) return;
      seen[key] = true; out.push(key);
    });
    return out;
  }
  function isDone(doneList, eventId, date) {
    if (!eventId || !parseDate(date)) return false;
    return normalizeDoneList(doneList).indexOf(doneKey(eventId, date)) >= 0;
  }
  /* 済みを付け外しした新しいリストを返す（元のリストは変えない） */
  function toggleDone(doneList, eventId, date) {
    var list = normalizeDoneList(doneList);
    if (!eventId || !parseDate(date)) return list;
    var key = doneKey(eventId, date);
    return list.indexOf(key) >= 0
      ? list.filter(function (k) { return k !== key; })
      : list.concat([key]);
  }
  /* 予定を消した時に、その予定の済みだけを取り除く */
  function removeDoneForEvent(doneList, eventId) {
    var prefix = eventId + "@";
    return normalizeDoneList(doneList).filter(function (k) {
      return k.indexOf(prefix) !== 0;
    });
  }
  /*
   * お知らせ一覧：⏳期限／🎬最終 の予定で、今日から14日以内の
   * 「済んでいない最初の発生分」を1件ずつ返す。済んだ分は出さない（v0.18）。
   * doneSet は doneKey の Set または配列。
   */
  function notices(events, today, doneSet) {
    var done = {};
    (doneSet ? Array.from(doneSet) : []).forEach(function (k) { done[k] = true; });
    var out = [];
    (events || []).forEach(function (ev) {
      if (ev.kind !== "deadline" && ev.kind !== "final") return;
      var dates = expandEvent(ev, today, addDays(today, 14));
      for (var i = 0; i < dates.length; i++) {
        if (done[doneKey(ev.id, dates[i])]) continue;
        var diff = diffDays(today, dates[i]);
        out.push({ event: ev, date: dates[i], diff: diff, stage: noticeStage(diff) });
        break;
      }
    });
    out.sort(function (a, b) { return a.diff - b.diff; });
    return out;
  }

  /* ---------- .ics 書き出し ---------- */
  function escapeText(s) {
    return String(s == null ? "" : s)
      .replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,")
      .replace(/\r\n|\r|\n/g, "\\n");
  }
  function unescapeText(s) {
    return String(s == null ? "" : s)
      .replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";")
      .replace(/\\\\/g, "\\");
  }
  function utf8Len(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.codePointAt(i);
      if (c > 0xffff) i++;
      n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    }
    return n;
  }
  /* 75バイトで折り返す（継続行は先頭に空白1つ。マルチバイト文字の途中で切らない） */
  function foldLine(line) {
    if (utf8Len(line) <= 75) return line;
    var parts = [], cur = "", curLen = 0, limit = 75;
    for (var i = 0; i < line.length; i++) {
      var ch = String.fromCodePoint(line.codePointAt(i));
      if (ch.length === 2) i++;
      var l = utf8Len(ch);
      if (curLen + l > limit) {
        parts.push(cur);
        cur = " " + ch; curLen = 1 + l; limit = 75;
      } else {
        cur += ch; curLen += l;
      }
    }
    if (cur) parts.push(cur);
    return parts.join("\r\n");
  }
  function icsDate(s) { return s.replace(/-/g, ""); }
  function icsDateTime(date, time) {
    return icsDate(date) + "T" + time.replace(":", "") + "00";
  }
  /* UNTIL: 終日開始なら日付、時刻開始なら UTC 日時（その日の終わり＝23:59:59 JST） */
  function icsUntil(ev) {
    if (!ev.time) return icsDate(ev.repeatUntil);
    return icsDate(ev.repeatUntil) + "T145959Z";
  }
  /*
   * 通知の時刻（v0.6）：ev.notifyTime は "HH:MM"（既定 "19:00"）。
   * 通知が「あり」の時だけ選べる時刻で、通常の予定は前日のその時刻、
   * ⏳期限・🎬最終は14・7・3・1日前の各その時刻に知らせる。
   * 「自動」では時刻を選ばせず従来どおり19時。フィールドなし・不正値は19:00。
   */
  function notifyTimeFor(ev) {
    var t = ev && ev.notifyTime;
    if (typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return t;
    return "19:00";
  }
  /* 実際に鳴る時刻：「あり」なら選んだ時刻、「自動」は19時固定 */
  function alarmTimeFor(ev) {
    return notifyFor(ev) === "on" ? notifyTimeFor(ev) : "19:00";
  }
  /* 「N日前の alarmTimeFor」に鳴る TRIGGER（開始時刻からの相対） */
  function triggerBefore(ev, daysBefore) {
    var startMin = 0;
    if (ev.time) {
      var p = ev.time.split(":");
      startMin = (+p[0]) * 60 + (+p[1]);
    }
    var ap = alarmTimeFor(ev).split(":");
    var alarmMin = (+ap[0]) * 60 + (+ap[1]);
    var offsetMin = -(daysBefore * 1440) + (alarmMin - startMin); /* 負の値 */
    var total = -offsetMin;
    var d = Math.floor(total / 1440);
    var h = Math.floor((total % 1440) / 60);
    var mi = total % 60;
    var s = "-P";
    if (d) s += d + "D";
    if (h || mi || !d) {
      s += "T";
      if (h) s += h + "H";
      if (mi) s += mi + "M";
      if (!h && !mi) s += "0S";
    }
    return s;
  }
  /*
   * 通知設定（v0.3）：ev.notify は 'auto'（既定）/ 'on' / 'off'。
   * フィールドなし・不正値は auto として扱う（既存データ互換）。
   * auto：⏳期限・🎬最終は14・7・3・1日前、📅毎週は前日、それ以外はなし（時刻は19時固定）。
   * on  ：⏳/🎬は4段階、それ以外は前日。時刻は notifyTime（既定19:00）で選べる（v0.6）。
   * off ：通知なし。
   * .ics書き出しのVALARMと、一覧の🔔表示はこの判定を共用する。
   */
  function notifyFor(ev) {
    return ev.notify === "on" || ev.notify === "off" ? ev.notify : "auto";
  }
  function alarmDaysFor(ev) {
    var notify = notifyFor(ev);
    if (notify === "off") return [];
    if (ev.kind === "deadline" || ev.kind === "final") return [14, 7, 3, 1];
    if (notify === "on") return [1];
    if (ev.repeat === "weekly") return [1];
    return [];
  }
  function hasNotify(ev) { return alarmDaysFor(ev).length > 0; }
  /*
   * カードの通知オンオフボタン（v0.8）：表示は現在の実効状態
   * （notify='on'、または 'auto' で自動判定が通知ありなら 🔔。
   *  'off'、または 'auto' で通知なしなら 🔔❌）。
   * タップで切り替えた後の notify 値：通知あり状態→'off'、通知なし状態→'on'。
   * フォームの「なし／あり／自動」3択は別に残る（こちらは手早いオンオフ用）。
   */
  function notifyButtonLabel(ev) { return hasNotify(ev) ? "🔔" : "🔔❌"; }
  function toggledNotify(ev) { return hasNotify(ev) ? "off" : "on"; }
  function buildICS(events, now, groupColors) {
    var stamp = (now || new Date()).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//hiro//kumakoyomi v1.1.1//JA",
      "CALSCALE:GREGORIAN",
      "BEGIN:VTIMEZONE",
      "TZID:Asia/Tokyo",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:+0900",
      "TZOFFSETTO:+0900",
      "TZNAME:JST",
      "END:STANDARD",
      "END:VTIMEZONE"
    ];
    (events || []).forEach(function (ev) {
      var icon = iconFor(ev);
      lines.push("BEGIN:VEVENT");
      lines.push("UID:" + (ev.uid || (ev.id || "event") + "@kumakoyomi"));
      lines.push("DTSTAMP:" + stamp);
      /*
       * 開始・終了（v0.11）：endDate / endTime があれば DTEND に反映する。
       * 終了未指定の時刻予定は従来どおり1時間後、終日は翌日（.icsのDTENDは排他的）。
       * 複数日で終了時刻が空欄なら、開始時刻と同じ時刻に終わる形にする。
       */
      var endD = endDateOf(ev);
      var endT = validTime(ev.endTime);
      if (ev.time) {
        lines.push("DTSTART;TZID=Asia/Tokyo:" + icsDateTime(ev.date, ev.time));
        var eDate, eTime;
        if (endD) {
          eDate = endD; eTime = endT || ev.time;
        } else if (endT && endT > ev.time) {
          eDate = ev.date; eTime = endT;
        } else {
          var p = ev.time.split(":"), endMin = (+p[0]) * 60 + (+p[1]) + 60;
          eDate = addDays(ev.date, Math.floor(endMin / 1440));
          eTime = pad2(Math.floor((endMin % 1440) / 60)) + ":" + pad2(endMin % 60);
        }
        lines.push("DTEND;TZID=Asia/Tokyo:" + icsDateTime(eDate, eTime));
      } else {
        lines.push("DTSTART;VALUE=DATE:" + icsDate(ev.date));
        lines.push("DTEND;VALUE=DATE:" + icsDate(addDays(endD || ev.date, 1)));
      }
      if (ev.repeat && ev.repeat !== "none") {
        var freq = { daily: "DAILY", weekly: "WEEKLY", monthly: "MONTHLY", yearly: "YEARLY" }[ev.repeat];
        var rrule = "RRULE:FREQ=" + freq;
        if (ev.repeatUntil) rrule += ";UNTIL=" + icsUntil(ev);
        lines.push(rrule);
      }
      /* 例外日（v0.11）：この回だけ削除した発生日は EXDATE で残す */
      var exdates = exdatesOf(ev);
      if (exdates.length && ev.repeat && ev.repeat !== "none") {
        if (ev.time) {
          lines.push("EXDATE;TZID=Asia/Tokyo:" + exdates.map(function (d) {
            return icsDateTime(d, ev.time);
          }).join(","));
        } else {
          lines.push("EXDATE;VALUE=DATE:" + exdates.map(icsDate).join(","));
        }
      }
      lines.push("SUMMARY:" + escapeText((icon ? icon + " " : "") + ev.title));
      if (ev.location) lines.push("LOCATION:" + escapeText(ev.location));
      if (ev.note) lines.push("DESCRIPTION:" + escapeText(ev.note));
      /* 予定ごとの色（v0.5）：auto以外だけ独自プロパティで残す */
      var colorKey = colorKeyFor(ev);
      if (colorKey !== "auto") lines.push("X-KUMAKOYOMI-COLOR:" + colorKey);
      /*
       * グループ・仮／確定・参加・更新者（v1.1）：
       * グループ名は標準の CATEGORIES、仮／確定は標準の STATUS、
       * 更新時刻は標準の LAST-MODIFIED（UTC）で表す。
       * 参加状態・更新者名・グループ色は標準に無いので X-KUMAKOYOMI-* で残す。
       */
      var group = groupOf(ev);
      if (group) lines.push("CATEGORIES:" + escapeText(group));
      lines.push("STATUS:" + (statusOf(ev) === "tentative" ? "TENTATIVE" : "CONFIRMED"));
      var participation = participationOf(ev);
      if (participation) {
        lines.push("X-KUMAKOYOMI-PARTICIPATION:" + participation.toUpperCase());
      }
      var gColorKey = groupColorKeyFor(ev, groupColors);
      if (group && gColorKey) lines.push("X-KUMAKOYOMI-GROUP-COLOR:" + gColorKey);
      var updMs = updatedAtMs(ev);
      if (updMs !== null) {
        lines.push("LAST-MODIFIED:" + new Date(updMs).toISOString()
          .replace(/[-:]/g, "").replace(/\.\d{3}/, ""));
      }
      var updBy = updatedByOf(ev);
      if (updBy) lines.push("X-KUMAKOYOMI-UPDATED-BY:" + escapeText(updBy));
      alarmDaysFor(ev).forEach(function (days) {
        lines.push("BEGIN:VALARM");
        lines.push("ACTION:DISPLAY");
        lines.push("DESCRIPTION:" + escapeText(ev.title));
        lines.push("TRIGGER:" + triggerBefore(ev, days));
        lines.push("END:VALARM");
      });
      lines.push("END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    return lines.map(foldLine).join("\r\n") + "\r\n";
  }

  /* ---------- .ics 読み込み ---------- */
  function unfold(text) {
    return String(text || "").replace(/\r\n[ \t]|\n[ \t]|\r[ \t]/g, "");
  }
  /* DTSTART の値 → {date, time}。UTC(Z付き)は JST に換算する */
  function parseIcsDateTime(value) {
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
    if (!m) return null;
    var date = fmtDate(+m[1], +m[2], +m[3]);
    if (!parseDate(date)) return null;
    if (m[4] === undefined) return { date: date, time: "" };
    var hh = +m[4], mm = +m[5];
    if (m[7] === "Z") {
      var total = hh * 60 + mm + 9 * 60; /* UTC→JST */
      date = addDays(date, Math.floor(total / 1440));
      hh = Math.floor((total % 1440) / 60);
      mm = total % 60;
    }
    return { date: date, time: pad2(hh) + ":" + pad2(mm) };
  }
  /* TRIGGER の相対期間（例 -P1DT5H / -PT15M / -P1W）→ 開始からの分数（負）。読めなければ null */
  function parseTriggerDuration(value) {
    var m = /^([+-])?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/
      .exec(String(value || "").trim());
    if (!m) return null;
    if (m[2] === undefined && m[3] === undefined && m[4] === undefined &&
        m[5] === undefined && m[6] === undefined) return null;
    var min = (+(m[2] || 0)) * 7 * 1440 + (+(m[3] || 0)) * 1440 +
      (+(m[4] || 0)) * 60 + (+(m[5] || 0)) + Math.floor((+(m[6] || 0)) / 60);
    return m[1] === "+" ? min : -min;
  }
  /*
   * VALARM の TRIGGER から通知の時刻を復元する（v0.6）。
   * 開始日より前の日に鳴るものだけを対象にする（当日・開始後の通知は
   * 「前日の時刻」という形に直せないため既定19:00のまま）。
   * 複数あって時刻が食い違う場合は、開始に最も近い通知の時刻を採る。
   */
  function restoreNotifyTime(ev) {
    if (!ev.date || !ev._triggers || !ev._triggers.length) return "19:00";
    var startSerial = toSerial(ev.date);
    var startMin = 0;
    if (ev.time) {
      var p = ev.time.split(":");
      startMin = (+p[0]) * 60 + (+p[1]);
    }
    var best = null; /* {totalMin, time} 開始に最も近い候補 */
    ev._triggers.forEach(function (tr) {
      var totalMin, time;
      if (tr.offsetMin !== undefined) {
        totalMin = startSerial * 1440 + startMin + tr.offsetMin;
      } else if (tr.absDate) {
        var ap = tr.absTime.split(":");
        totalMin = toSerial(tr.absDate) * 1440 + (+ap[0]) * 60 + (+ap[1]);
      } else return;
      var alarmSerial = Math.floor(totalMin / 1440);
      if (alarmSerial >= startSerial) return;
      var tod = totalMin - alarmSerial * 1440;
      time = pad2(Math.floor(tod / 60)) + ":" + pad2(tod % 60);
      if (!best || totalMin > best.totalMin) best = { totalMin: totalMin, time: time };
    });
    return best ? best.time : "19:00";
  }
  /*
   * .ics テキスト → {events, skipped}
   * SUMMARY 先頭の頻度アイコンは剥がして kind/repeat に反映する
   * （RRULE がある場合は繰り返しは RRULE を正とする）。
   * VALARM があれば notify='on'、なければ 'off'（元の通知設定を保つため。
   * auto で書き出したものは、通知が付いたものは on、付かなかったものは off になる）。
   * TRIGGER から復元できれば notifyTime に入れる（できなければ既定19:00。v0.6）。
   * X-KUMAKOYOMI-COLOR があれば color に復元（不正値は auto）、なければ auto。
   * id は付けない（呼び出し側で付ける）。
   */
  function parseICS(text) {
    var lines = unfold(text).split(/\r\n|\n|\r/);
    var events = [], skipped = 0, cur = null, inAlarm = false;
    lines.forEach(function (line) {
      if (line === "BEGIN:VEVENT") { cur = {}; inAlarm = false; return; }
      if (line === "END:VEVENT") {
        if (cur && cur.title !== undefined && cur.date) events.push(cur);
        else if (cur) skipped++;
        cur = null; return;
      }
      if (!cur) return;
      if (line === "BEGIN:VALARM") { inAlarm = true; cur._hasAlarm = true; return; }
      if (line === "END:VALARM") { inAlarm = false; return; }
      if (inAlarm) {
        var tidx = line.indexOf(":");
        if (tidx >= 0) {
          var tparts = line.slice(0, tidx).split(";");
          if (tparts[0].toUpperCase() === "TRIGGER") {
            var tvalue = line.slice(tidx + 1);
            var params = tparts.slice(1).join(";").toUpperCase();
            cur._triggers = cur._triggers || [];
            if (params.indexOf("VALUE=DATE-TIME") >= 0) {
              var adt = parseIcsDateTime(tvalue);
              if (adt && adt.time) cur._triggers.push({ absDate: adt.date, absTime: adt.time });
            } else if (params.indexOf("RELATED=END") < 0) {
              var off = parseTriggerDuration(tvalue);
              if (off !== null) cur._triggers.push({ offsetMin: off });
            }
          }
        }
        return;
      }
      var idx = line.indexOf(":");
      if (idx < 0) return;
      var name = line.slice(0, idx).split(";")[0].toUpperCase();
      var value = line.slice(idx + 1);
      if (name === "SUMMARY") {
        var title = unescapeText(value).trim();
        var kind = "auto", repeatHint = "";
        for (var i = 0; i < KNOWN_ICONS.length; i++) {
          var ic = KNOWN_ICONS[i];
          if (title.indexOf(ic) === 0) {
            title = title.slice(ic.length).replace(/^\s+/, "");
            if (ic === ICONS.deadline) kind = "deadline";
            else if (ic === ICONS.irregular) kind = "irregular";
            else if (ic === ICONS.final) kind = "final";
            else if (ic === ICONS.daily) repeatHint = "daily";
            else if (ic === ICONS.weekly) repeatHint = "weekly";
            else if (ic === ICONS.monthly) repeatHint = "monthly";
            break;
          }
        }
        cur.title = title;
        cur.kind = kind;
        cur._repeatHint = repeatHint;
      } else if (name === "DTSTART") {
        var dt = parseIcsDateTime(value);
        if (dt) { cur.date = dt.date; cur.time = dt.time; }
      } else if (name === "DTEND") {
        var de = parseIcsDateTime(value);
        if (de) { cur._endDate = de.date; cur._endTime = de.time; }
      } else if (name === "EXDATE") {
        cur._exdates = cur._exdates || [];
        value.split(",").forEach(function (v) {
          var xd = parseIcsDateTime(v);
          if (xd) cur._exdates.push(xd.date);
        });
      } else if (name === "LOCATION") {
        cur.location = unescapeText(value);
      } else if (name === "RRULE") {
        value.split(";").forEach(function (part) {
          var kv = part.split("=");
          if (kv[0] === "FREQ") {
            cur.repeat = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" }[kv[1]] || "none";
          } else if (kv[0] === "UNTIL") {
            var u = parseIcsDateTime(kv[1]);
            if (u) cur.repeatUntil = u.date;
          }
        });
      } else if (name === "DESCRIPTION") {
        cur.note = unescapeText(value);
      } else if (name === "X-KUMAKOYOMI-COLOR") {
        var ck = value.trim().toLowerCase();
        cur.color = Object.prototype.hasOwnProperty.call(EVENT_COLORS, ck) ? ck : "auto";
      } else if (name === "UID") {
        cur.uid = value.trim();
      } else if (name === "CATEGORIES") {
        /* 複数ある場合は先頭をグループ名とする（\, は区切りではない） */
        var parts = [], buf = "";
        for (var ci = 0; ci < value.length; ci++) {
          if (value[ci] === "\\" && ci + 1 < value.length) {
            buf += value[ci] + value[ci + 1]; ci++;
          } else if (value[ci] === ",") { parts.push(buf); buf = ""; }
          else buf += value[ci];
        }
        parts.push(buf);
        cur.group = unescapeText(parts[0] || "").trim();
      } else if (name === "STATUS") {
        cur.status = value.trim().toUpperCase() === "TENTATIVE"
          ? "tentative" : "confirmed";
      } else if (name === "X-KUMAKOYOMI-PARTICIPATION") {
        var pv = value.trim().toLowerCase();
        cur.participation = pv === "yes" || pv === "no" || pv === "maybe" ? pv : "";
      } else if (name === "X-KUMAKOYOMI-GROUP-COLOR") {
        var gck = value.trim().toLowerCase();
        if (Object.prototype.hasOwnProperty.call(EVENT_COLORS, gck)) {
          cur.groupColor = gck;
        }
      } else if (name === "LAST-MODIFIED") {
        var lm = parseIcsDateTime(value);
        if (lm && lm.time) {
          /* parseIcsDateTime は UTC(Z) を JST に換算済み。ISO(UTC)へ戻す */
          var lmMs = Date.UTC(+lm.date.slice(0, 4), +lm.date.slice(5, 7) - 1,
            +lm.date.slice(8, 10), +lm.time.slice(0, 2), +lm.time.slice(3, 5)) -
            9 * 3600000;
          cur.updatedAt = new Date(lmMs).toISOString();
        }
      } else if (name === "X-KUMAKOYOMI-UPDATED-BY") {
        cur.updatedBy = unescapeText(value).trim();
      }
    });
    events.forEach(function (ev) {
      if (!ev.repeat) ev.repeat = ev._repeatHint || "none";
      if (!ev.repeatUntil) ev.repeatUntil = "";
      if (!ev.kind) ev.kind = "auto";
      if (ev.time === undefined) ev.time = "";
      if (!ev.note) ev.note = "";
      ev.notify = ev._hasAlarm ? "on" : "off";
      ev.notifyTime = restoreNotifyTime(ev);
      if (!ev.color) ev.color = "auto";
      if (!ev.location) ev.location = "";
      ev.group = groupOf(ev);
      ev.status = statusOf(ev);
      ev.participation = participationOf(ev);
      ev.updatedBy = updatedByOf(ev);
      if (updatedAtMs(ev) === null) ev.updatedAt = "";
      if (typeof ev.uid !== "string") ev.uid = "";
      ev.exdates = exdatesOf({ exdates: ev._exdates || [] });
      /*
       * 終了の復元（v0.11）：終日のDTENDは排他的なので前日が終了日。
       * 時刻予定で「開始+1時間」は既定形なので未指定に戻す。
       * 複数日で終了時刻＝開始時刻も未指定に戻す（書き出しの既定形）。
       */
      ev.endDate = ""; ev.endTime = "";
      if (ev._endDate) {
        if (!ev.time) {
          var lastDay = addDays(ev._endDate, -1);
          if (lastDay > ev.date) ev.endDate = lastDay;
        } else if (ev._endDate > ev.date) {
          /* 開始+1時間で日付をまたいだだけなら既定形（未指定に戻す） */
          var sMin = (+ev.time.slice(0, 2)) * 60 + (+ev.time.slice(3, 5));
          var eMin = diffDays(ev.date, ev._endDate) * 1440 +
            (+(ev._endTime || "00:00").slice(0, 2)) * 60 +
            (+(ev._endTime || "00:00").slice(3, 5));
          if (eMin - sMin !== 60) {
            ev.endDate = ev._endDate;
            if (ev._endTime && ev._endTime !== ev.time) ev.endTime = ev._endTime;
          }
        } else if (ev._endDate === ev.date && ev._endTime > ev.time) {
          var sp = ev.time.split(":");
          var plus1 = (+sp[0]) * 60 + (+sp[1]) + 60;
          var plus1Time = pad2(Math.floor((plus1 % 1440) / 60)) + ":" + pad2(plus1 % 60);
          if (!(plus1 < 1440 && ev._endTime === plus1Time)) ev.endTime = ev._endTime;
        }
      }
      delete ev._repeatHint;
      delete ev._hasAlarm;
      delete ev._triggers;
      delete ev._exdates;
      delete ev._endDate;
      delete ev._endTime;
    });
    return { events: events, skipped: skipped };
  }

  /* ---------- 削除（v0.6） ---------- */
  /* 該当IDの予定だけを取り除いた新しい配列を返す（元の配列は変えない） */
  function deleteEvent(events, id) {
    return (events || []).filter(function (ev) { return ev.id !== id; });
  }

  /* ---------- 日本の祝日（v0.7） ----------
   * 祝日は表示だけに使う（予定データにも .ics にも入れない）。
   * 春分・秋分は1980〜2099年向けの近似式で計算する。
   * 振替休日：祝日が日曜なら、次の「祝日でない日」。
   * 国民の休日：前後が祝日に挟まれた平日（土日は除く）。 */
  function nthMonday(y, m, n) {
    var first = fmtDate(y, m, 1);
    var offset = (8 - weekday(first)) % 7; /* 1日→最初の月曜までの日数 */
    return fmtDate(y, m, 1 + offset + (n - 1) * 7);
  }
  function equinoxDay(y, autumn) {
    var base = autumn ? 23.2488 : 20.8431;
    return Math.floor(base + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  }
  var holidayCache = {};
  /* その年の祝日 { "YYYY-MM-DD": 名前 }（振替・国民の休日を含む） */
  function holidaysOfYear(y) {
    if (holidayCache[y]) return holidayCache[y];
    var map = {};
    function add(m, d, name) { map[fmtDate(y, m, d)] = name; }
    add(1, 1, "元日");
    map[nthMonday(y, 1, 2)] = "成人の日";
    add(2, 11, "建国記念の日");
    add(2, 23, "天皇誕生日");
    add(3, equinoxDay(y, false), "春分の日");
    add(4, 29, "昭和の日");
    add(5, 3, "憲法記念日");
    add(5, 4, "みどりの日");
    add(5, 5, "こどもの日");
    map[nthMonday(y, 7, 3)] = "海の日";
    add(8, 11, "山の日");
    map[nthMonday(y, 9, 3)] = "敬老の日";
    add(9, equinoxDay(y, true), "秋分の日");
    map[nthMonday(y, 10, 2)] = "スポーツの日";
    add(11, 3, "文化の日");
    add(11, 23, "勤労感謝の日");
    /* 国民の休日（前後が祝日の平日） */
    var base = Object.keys(map);
    base.forEach(function (date) {
      var mid = addDays(date, 1);
      if (parseDate(mid).y !== y || map[mid]) return;
      var wd = weekday(mid);
      if (wd === 0 || wd === 6) return;
      if (map[addDays(mid, 1)]) map[mid] = "国民の休日";
    });
    /* 振替休日（日曜の祝日→次の祝日でない日。国民の休日も飛ばす） */
    base.forEach(function (date) {
      if (weekday(date) !== 0) return;
      var next = addDays(date, 1);
      while (map[next]) next = addDays(next, 1);
      if (parseDate(next).y === y) map[next] = "振替休日";
    });
    holidayCache[y] = map;
    return map;
  }
  /* 日付の祝日名。祝日でなければ "" */
  function holidayName(date) {
    var p = parseDate(date);
    if (!p) return "";
    return holidaysOfYear(p.y)[date] || "";
  }

  /* ---------- 検索（v0.7） ---------- */
  /* 種類の表示名（検索結果用）。期限・不定期・最終は種類、他は繰り返し */
  function kindLabel(ev) {
    if (ev.kind === "deadline") return "⏳ 期限あり";
    if (ev.kind === "irregular") return "🔀 不定期";
    if (ev.kind === "final") return "🎬 最終";
    return { daily: "🔁 毎日", weekly: "📅 毎週", monthly: "🗓 毎月",
             yearly: "🗓 毎年" }[ev.repeat] || "単発";
  }
  /*
   * 予定名・メモの部分一致検索（英字は大文字小文字を区別しない）。
   * 繰り返し予定も1件として、日付→時刻（終日が先）→タイトル順に返す。
   * 検索語が空（空白だけ含む）なら空配列。
   */
  function searchEvents(events, query) {
    var q = String(query == null ? "" : query).trim().toLowerCase();
    if (!q) return [];
    return (events || []).filter(function (ev) {
      return String(ev.title || "").toLowerCase().indexOf(q) >= 0 ||
        String(ev.note || "").toLowerCase().indexOf(q) >= 0 ||
        String(ev.location || "").toLowerCase().indexOf(q) >= 0 ||
        groupOf(ev).toLowerCase().indexOf(q) >= 0 ||
        updatedByOf(ev).toLowerCase().indexOf(q) >= 0;
    }).slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      var ta = a.time || "", tb = b.time || "";
      if (ta !== tb) return ta < tb ? -1 : 1;
      return a.title < b.title ? -1 : 1;
    });
  }

  /* ---------- 読み込みの重複チェック（v0.11） ----------
   * 同じ予定名・同じ開始日・同じ開始時刻の予定が既にあれば重複とみなす。
   * 取り込む側同士の重複も、受け入れた分と比べて飛ばす。 */
  function isDuplicateEvent(existing, candidate) {
    if (!existing || !candidate) return false;
    return String(existing.title || "").trim() === String(candidate.title || "").trim() &&
      existing.date === candidate.date &&
      (existing.time || "") === (candidate.time || "");
  }
  function dedupeImport(existingEvents, incoming) {
    var pool = (existingEvents || []).slice();
    var accepted = [], duplicates = 0;
    (incoming || []).forEach(function (ev) {
      var dup = pool.some(function (e) { return isDuplicateEvent(e, ev); });
      if (dup) { duplicates++; return; }
      accepted.push(ev);
      pool.push(ev);
    });
    return { accepted: accepted, duplicates: duplicates };
  }


  /*
   * 変更の受け取り（v1.1、本人の決定「選択方式」）：
   * 同じ予定（UIDが一致）の変更を受け取った時は、自動で上書きせず、
   * 変更内容を見せて「上書きする／しない」を選べる形にする。
   * planImport は取り込みを3つに仕分けるだけ（データは変えない）：
   *   added      … 新規（そのまま追加してよい）
   *   conflicts  … 同じUIDで内容が違う（確認が要る。changes に変更点）
   *   duplicates … 同じUIDで内容も同じ、または従来の重複（飛ばす）
   * UIDが無い予定は従来どおり「同じ予定名・開始日・開始時刻」で重複判定する。
   */
  function uidOf(ev) {
    return ev && typeof ev.uid === "string" ? ev.uid.trim() : "";
  }
  /* 受け取った予定が既存のどれと同じ予定か（UID一致）。なければ null */
  function matchByUid(existingEvents, incoming) {
    var uid = uidOf(incoming);
    if (!uid) return null;
    var found = null;
    (existingEvents || []).forEach(function (ev) {
      if (found) return;
      if (uidOf(ev) === uid || uid === (ev.id || "") + "@kumakoyomi") found = ev;
    });
    return found;
  }
  var REPEAT_LABELS = { none: "なし", daily: "毎日", weekly: "毎週",
                        monthly: "毎月", yearly: "毎年" };
  function fieldText(ev, field) {
    switch (field) {
      case "title": return String(ev.title || "");
      case "date": return ev.date || "";
      case "time": return ev.time || "終日";
      case "endDate": return endDateOf(ev) || "（なし）";
      case "endTime": return validTime(ev.endTime) || "（なし）";
      case "location": return ev.location || "（なし）";
      case "repeat": return REPEAT_LABELS[ev.repeat] || "なし";
      case "repeatUntil": return ev.repeatUntil || "（なし）";
      case "kind": return kindLabel(ev);
      case "note": return ev.note || "（なし）";
      case "color": return colorKeyFor(ev) === "auto" ? "自動" : colorKeyFor(ev);
      case "group": return groupOf(ev) || "（なし）";
      case "status": return statusLabel(ev);
      case "participation": return participationLabel(ev) || "（未選択）";
      case "exdates": return exdatesOf(ev).join("、") || "（なし）";
      case "notify": {
        var days = alarmDaysFor(ev);
        return days.length
          ? days.map(function (d) { return d + "日前"; }).join("・") +
            " " + alarmTimeFor(ev)
          : "なし";
      }
    }
    return "";
  }
  var DIFF_FIELDS = [
    ["title", "予定名"], ["date", "開始日"], ["time", "開始時刻"],
    ["endDate", "終了日"], ["endTime", "終了時刻"], ["location", "場所"],
    ["repeat", "繰り返し"], ["repeatUntil", "繰り返しの終了日"],
    ["kind", "種類"], ["note", "メモ"], ["color", "色"],
    ["group", "グループ"], ["status", "仮／確定"],
    ["participation", "参加"], ["exdates", "この回だけ削除"],
    ["notify", "通知"]
  ];
  /*
   * 既存と受け取った予定の変更点 [{field, label, before, after}]。
   * 通知は「自動→あり／なし」の変換で見かけが変わるため、鳴り方
   * （何日前の何時か）で比べる。更新者・更新時刻だけの違いは変更としない。
   */
  function diffEvents(existing, incoming) {
    var changes = [];
    DIFF_FIELDS.forEach(function (pair) {
      var before = fieldText(existing, pair[0]);
      var after = fieldText(incoming, pair[0]);
      if (before !== after) {
        changes.push({ field: pair[0], label: pair[1],
                       before: before, after: after });
      }
    });
    return changes;
  }
  function planImport(existingEvents, incoming) {
    var pool = (existingEvents || []).slice();
    var added = [], conflicts = [], duplicates = 0;
    (incoming || []).forEach(function (ev) {
      var same = matchByUid(pool, ev);
      if (same) {
        var changes = diffEvents(same, ev);
        if (changes.length) {
          conflicts.push({ existing: same, incoming: ev, changes: changes });
        } else duplicates++;
        return;
      }
      var dup = pool.some(function (e) { return isDuplicateEvent(e, ev); });
      if (dup) { duplicates++; return; }
      added.push(ev);
      pool.push(ev);
    });
    return { added: added, conflicts: conflicts, duplicates: duplicates };
  }
  /*
   * 仕分け結果を適用した新しい予定配列を返す（元の配列は変えない）。
   * acceptIds：上書きしてよい既存予定のID一覧（確認で「上書きする」を選んだ分）。
   * 上書きしても既存のIDは保つ（済みチェックの記録が切れないため）。
   * newIdFn：新規追加分にIDを付ける関数（省略時はそのまま）。
   */
  function applyImport(existingEvents, plan, acceptIds, newIdFn) {
    var accept = {};
    (acceptIds || []).forEach(function (id) { accept[id] = true; });
    var byExistingId = {};
    (plan.conflicts || []).forEach(function (c) {
      if (accept[c.existing.id]) byExistingId[c.existing.id] = c.incoming;
    });
    var out = (existingEvents || []).map(function (ev) {
      var incoming = byExistingId[ev.id];
      if (!incoming) return ev;
      var merged = normalizeEvent(incoming);
      merged.id = ev.id;
      if (!merged.uid) merged.uid = uidOf(ev);
      /* 更新情報が受け取った側に無ければ、既存のものを残す */
      if (!merged.updatedBy) merged.updatedBy = updatedByOf(ev);
      if (!merged.updatedAt) merged.updatedAt = ev.updatedAt || "";
      return merged;
    });
    (plan.added || []).forEach(function (ev) {
      var copy = normalizeEvent(ev);
      if (newIdFn) copy.id = newIdFn();
      out.push(copy);
    });
    return out;
  }

  /* ---------- バージョンの履歴（v0.9、使い方タブに表示） ----------
     利用者向けの言葉で、新しい順。版を上げたら先頭に1件足し、VERSION も合わせる。 */
  var VERSION = "v1.1.1";
  var VERSION_HISTORY = [
    { version: "v1.1.1", text: "使い方に「Museに頼む時のプロンプト（統一ひな形）」を追加。最初に決める3つ（グループ名・グループの色・自分の名前）と、コピペできる頼み方のひな形を置いた。" },
    { version: "v1.1", text: "グループ（名前は自由入力、グループごとに色を固定、表示・非表示の切り替え）、仮／確定、参加／不参加／確認中、更新した人と時刻を追加。同じ予定の変更を受け取った時は、自動で上書きせず変更内容を見せて選べるようにした。" },
    { version: "v1.0", text: "正式版。有料記事『やることを把握できなくなったので、Museの予定だけを入れる『くま暦』無料アプリを作った』公開に合わせて。" },
    { version: "v0.26", text: "使い方に「機種変更の時の移し方」を追加。.icsで移るもの（予定・色・通知の鳴り方）と移らないもの（済みの記録・表示設定）を正直に書いた。" },
    { version: "v0.25", text: "使い方に「くま暦と純正カレンダーのすみ分け」を追加。済みチェックはくま暦の中だけの印で純正には反映されないこと、2つが自動でつながる仕組みはないことを正直に書いた。" },
    { version: "v0.24", text: "使い方のiPhone設定の名前と項目を、実機の表示（「デフォルトの通知の時間」の「予定」「終日予定」）に合わせた。「予定の時刻」を選ぶと開始時刻に通知が来ることも追加。" },
    { version: "v0.23", text: "使い方の通知の注意を具体化。通知なしの予定でもiPhoneの「デフォルトの通知時刻」（例：2時間前）が勝手に付くこと、読み込む前に設定で「なし」にしておくこと、付いてしまった時の直し方、期限ものの事前通知はデフォルトを「なし」にしても残ることを追加。" },
    { version: "v0.22", text: "使い方に、既定のカレンダーに入ってしまっても予定を1つずつ開いて専用カレンダーへ移せることと、件数が多い時は入れ替えの方が早いことを追加。" },
    { version: "v0.21", text: "使い方の純正カレンダーへの追加手順を実機確認に合わせて修正。「カレンダーに追加」の後にカレンダーを選ぶことと、確認しないと既定のカレンダーに入る注意を明記。" },
    { version: "v0.20", text: "使い方に、純正カレンダー（iPhone）側の予定入れ替え手順を追加。" },
    { version: "v0.19", text: "データタブに「予定を全部消す」を追加。予定を入れ替える時に、古い予定をまとめて消せる。" },
    { version: "v0.18", text: "予定に「済み」チェックを追加。終わった回に印を付けられ、お知らせには出なくなる。" },
    { version: "v0.17", text: "週タブで前週／翌週へ移動した時、画面の一番上に戻るようにした。" },
    { version: "v0.16", text: "予定がない時の案内を、使い方タブへの誘導に整理した。" },
    { version: "v0.15", text: "ヘッダーと使い方の注意書きを3行表示にした。" },
    { version: "v0.14", text: "月表示で予定名が長いと画面が横長になる不具合を修正。選択した日の予定名と丸を白くして読みやすくした。" },
    { version: "v0.13", text: "使い方の「はじめに」を分かりやすく書き換え。.icsをiPhoneのカレンダーに入れる手順（メール添付）を明記。" },
    { version: "v0.12", text: "転載・再配布の注意書きを赤い太字にして、目立つようにした。" },
    { version: "v0.11", text: "この回だけ削除、開始・終了の日付と時刻、複製、週の始まりの選択、場所、読み込みの重複チェック、月表示の予定名、文字サイズ、期限が近い時の色を追加。" },
    { version: "v0.10", text: "週タブの一番下にも前週／翌週ボタンを追加（今週以外では「今週に戻る」も）。" },
    { version: "v0.9", text: "「使い方」タブを追加。使い方とバージョンの履歴をここに集めた。" },
    { version: "v0.8", text: "予定カードの右に編集・削除・通知を縦に並べた。カードの🔔で通知のオンオフを切り替えられるように。「期限」は「期限あり」に。" },
    { version: "v0.7", text: "予定カードにも削除ボタンを追加。祝日の表示／非表示と、予定の検索を追加。" },
    { version: "v0.6", text: "今日・週にも前後の移動を追加。通知が「あり」の時は、通知の時刻を選べるように。" },
    { version: "v0.5", text: "予定ごとに文字の色を選べるように。アイコンがカレンダーをめくるクマに。" },
    { version: "v0.4", text: "通知の選択肢の順番を「なし／あり／自動」に。" },
    { version: "v0.3", text: "予定ごとに通知あり／なしを選べるように（.ics書き出しに反映）。" },
    { version: "v0.2", text: "月を最初に表示し、種類ごとに色分け。タブを月・今日・週・データに整理。" },
    { version: "v0.1", text: "最初の試作。月・今日・週の表示、予定の追加・編集・削除、.icsの読み込み・書き出し。" }
  ];

  var api = {
    VERSION: VERSION, VERSION_HISTORY: VERSION_HISTORY,
    ICONS: ICONS,
    parseDate: parseDate, daysInMonth: daysInMonth, fmtDate: fmtDate,
    addDays: addDays, shiftDate: shiftDate, weekDates: weekDates,
    normalizeWeekMode: normalizeWeekMode, weekStartFor: weekStartFor,
    exdatesOf: exdatesOf, endDateOf: endDateOf, durationDays: durationDays,
    addExdate: addExdate, URGENT_COLOR: URGENT_COLOR, isUrgent: isUrgent,
    isDuplicateEvent: isDuplicateEvent, dedupeImport: dedupeImport,
    diffDays: diffDays, weekday: weekday, todayStr: todayStr,
    iconFor: iconFor, KIND_COLORS: KIND_COLORS, kindKeyFor: kindKeyFor,
    EVENT_COLORS: EVENT_COLORS, colorKeyFor: colorKeyFor,
    colorFor: colorFor, dotsFor: dotsFor, dotStatesFor: dotStatesFor,
    expandEvent: expandEvent, occurrencesFor: occurrencesFor,
    remainingLabel: remainingLabel, noticeStage: noticeStage,
    doneKey: doneKey, normalizeDoneList: normalizeDoneList,
    isDone: isDone, toggleDone: toggleDone,
    removeDoneForEvent: removeDoneForEvent, notices: notices,
    buildICS: buildICS, parseICS: parseICS, foldLine: foldLine, utf8Len: utf8Len,
    notifyFor: notifyFor, alarmDaysFor: alarmDaysFor, hasNotify: hasNotify,
    notifyButtonLabel: notifyButtonLabel, toggledNotify: toggledNotify,
    notifyTimeFor: notifyTimeFor, alarmTimeFor: alarmTimeFor,
    triggerBefore: triggerBefore, deleteEvent: deleteEvent,
    holidaysOfYear: holidaysOfYear, holidayName: holidayName,
    kindLabel: kindLabel, searchEvents: searchEvents,
    groupOf: groupOf, statusOf: statusOf, statusLabel: statusLabel,
    participationOf: participationOf, participationLabel: participationLabel,
    PARTICIPATION_LABELS: PARTICIPATION_LABELS,
    updatedByOf: updatedByOf, updatedAtMs: updatedAtMs,
    updatedLabel: updatedLabel, touchEvent: touchEvent,
    normalizeEvent: normalizeEvent,
    normalizeGroupColors: normalizeGroupColors,
    normalizeHiddenGroups: normalizeHiddenGroups,
    groupsOf: groupsOf, groupColorKeyFor: groupColorKeyFor,
    effectiveColorFor: effectiveColorFor,
    isGroupHidden: isGroupHidden, visibleEvents: visibleEvents,
    mergeGroupColors: mergeGroupColors,
    uidOf: uidOf, matchByUid: matchByUid, diffEvents: diffEvents,
    planImport: planImport, applyImport: applyImport
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.KumaKoyomi = api;
})(typeof window !== "undefined" ? window : globalThis);
