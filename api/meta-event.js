// Vercel Serverless Function: Meta Conversions API
// Set META_PIXEL_ID and META_ACCESS_TOKEN in Vercel Project Settings > Environment Variables.

module.exports = async function handler(req, res) {
  const pixelId = process.env.META_PIXEL_ID;
  const accessToken = process.env.META_ACCESS_TOKEN;
  const apiVersion = process.env.META_API_VERSION || "v27.0";

  // The Pixel ID is public and can be returned to initialize browser Pixel.
  // The Conversions API access token is never returned to the browser.
  if (req.method === "GET") {
    if (!pixelId) {
      return res.status(503).json({ error: "Meta Pixel ID is not configured on the server" });
    }
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ pixel_id: pixelId });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!pixelId || !accessToken) {
    return res.status(503).json({ error: "Meta CAPI is not configured on the server" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = null; }
  }
  if (!body || typeof body !== "object") {
    return res.status(400).json({ error: "Invalid JSON body" });
  }

  const allowedEvents = new Set(["PageView", "Subscribe"]);
  const eventName = body.event_name;
  const eventId = body.event_id;
  if (!allowedEvents.has(eventName) || typeof eventId !== "string" || eventId.length > 200) {
    return res.status(400).json({ error: "Invalid event name or event ID" });
  }

  const forwardedFor = req.headers["x-forwarded-for"];
  const clientIp = typeof forwardedFor === "string" ? forwardedFor.split(",")[0].trim() : undefined;
  const userAgent = req.headers["user-agent"];

  const event = {
    event_name: eventName,
    event_time: Math.floor(Date.now() / 1000),
    event_id: eventId,
    action_source: "website",
    event_source_url: typeof body.event_source_url === "string" ? body.event_source_url.slice(0, 2000) : undefined,
    user_data: {
      client_ip_address: clientIp,
      client_user_agent: userAgent,
      fbp: typeof body.fbp === "string" ? body.fbp : undefined,
      fbc: typeof body.fbc === "string" ? body.fbc : undefined
    }
  };

  // Remove undefined values before sending to Meta.
  for (const key of Object.keys(event)) {
    if (event[key] === undefined) delete event[key];
  }
  for (const key of Object.keys(event.user_data)) {
    if (event.user_data[key] === undefined) delete event.user_data[key];
  }

  const payload = { data: [event] };
  if (process.env.META_TEST_EVENT_CODE) {
    payload.test_event_code = process.env.META_TEST_EVENT_CODE;
  }

  try {
    const url = `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`;
    const metaResponse = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await metaResponse.json();
    if (!metaResponse.ok) {
      console.error("Meta CAPI error:", result);
      return res.status(502).json({ error: "Meta rejected the event", details: result });
    }
    return res.status(200).json({ success: true, events_received: result.events_received, fbtrace_id: result.fbtrace_id });
  } catch (error) {
    console.error("Meta CAPI request failed:", error);
    return res.status(502).json({ error: "Could not contact Meta" });
  }
};
