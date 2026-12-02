// 信号機マップ共有バックエンド (Cloudflare Worker + D1)
// API:
//   GET    /api/signals        全ユーザーの公開信号を取得
//   POST   /api/signals        公開する（id を含め、deviceId が一致すれば上書き更新）
//   DELETE /api/signals/{id}   自分の投稿だけ削除（deviceId で照合）
// それ以外は静的アセット (index.html) を返す。

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };

async function ensureTable(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS signals (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      red REAL NOT NULL,
      green REAL NOT NULL,
      anchor REAL NOT NULL,
      device_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`
  ).run();
}

function bad(message, status = 400) {
  return new Response(JSON.stringify({ error: message }), { status, headers: JSON_HEADERS });
}

function validNum(v, min, max) {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

async function handleApi(request, env, url) {
  await ensureTable(env);

  if (request.method === "GET" && url.pathname === "/api/signals") {
    const { results } = await env.DB.prepare(
      "SELECT id, name, lat, lng, red, green, anchor, created_at AS createdAt FROM signals ORDER BY created_at DESC LIMIT 500"
    ).all();
    return new Response(JSON.stringify({ signals: results }), { headers: JSON_HEADERS });
  }

  if (request.method === "POST" && url.pathname === "/api/signals") {
    let b;
    try { b = await request.json(); } catch { return bad("invalid json"); }
    if (typeof b.deviceId !== "string" || b.deviceId.length < 8 || b.deviceId.length > 64) return bad("deviceId required");
    if (!validNum(b.lat, -90, 90) || !validNum(b.lng, -180, 180)) return bad("invalid lat/lng");
    if (!validNum(b.red, 0.1, 3600) || !validNum(b.green, 0.1, 3600)) return bad("invalid red/green");
    if (!validNum(b.anchor, 0, 4102444800000)) return bad("invalid anchor");
    const name = (typeof b.name === "string" && b.name.trim() ? b.name.trim() : "信号機").slice(0, 30);

    // 上書き更新: id があり、持ち主が一致する場合のみ
    if (typeof b.id === "string" && b.id) {
      const row = await env.DB.prepare("SELECT device_id FROM signals WHERE id = ?").bind(b.id).first();
      if (row) {
        if (row.device_id !== b.deviceId) return bad("not your signal", 403);
        await env.DB.prepare(
          "UPDATE signals SET name=?, lat=?, lng=?, red=?, green=?, anchor=? WHERE id=?"
        ).bind(name, b.lat, b.lng, b.red, b.green, b.anchor, b.id).run();
        return new Response(JSON.stringify({ id: b.id, updated: true }), { headers: JSON_HEADERS });
      }
    }

    // 乱用防止: 端末ごとの投稿数上限
    const cnt = await env.DB.prepare("SELECT COUNT(*) AS c FROM signals WHERE device_id = ?").bind(b.deviceId).first();
    if (cnt && cnt.c >= 100) return bad("too many signals for this device", 429);

    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO signals (id, name, lat, lng, red, green, anchor, device_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)"
    ).bind(id, name, b.lat, b.lng, b.red, b.green, b.anchor, b.deviceId, Date.now()).run();
    return new Response(JSON.stringify({ id }), { status: 201, headers: JSON_HEADERS });
  }

  const del = url.pathname.match(/^\/api\/signals\/([A-Za-z0-9-]+)$/);
  if (request.method === "DELETE" && del) {
    let deviceId = request.headers.get("X-Device-Id") || "";
    if (!deviceId) {
      try { const b = await request.json(); deviceId = b.deviceId || ""; } catch { /* no body */ }
    }
    if (!deviceId) return bad("deviceId required");
    const res = await env.DB.prepare("DELETE FROM signals WHERE id = ? AND device_id = ?").bind(del[1], deviceId).run();
    if (!res.meta || res.meta.changes === 0) return bad("not found or not yours", 404);
    return new Response(JSON.stringify({ deleted: true }), { headers: JSON_HEADERS });
  }

  return bad("not found", 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, url);
      } catch (e) {
        return bad("server error: " + (e && e.message ? e.message : "unknown"), 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
