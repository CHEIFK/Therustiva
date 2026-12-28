const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });

export async function onRequestPost({ request, env }) {
  if (!env.RESEND_API_KEY) {
    return json({ error: "Email service is not configured." }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  // Quietly accept bot submissions caught by the hidden honeypot.
  if (typeof body.website === "string" && body.website.trim()) {
    return json({ ok: true });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";

  if (!name || name.length > 100) {
    return json({ error: "Please enter a valid name." }, 400);
  }
  if (
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return json({ error: "Please enter a valid email address." }, 400);
  }
  if (!message || message.length > 5000) {
    return json({ error: "Please enter a message (up to 5,000 characters)." }, 400);
  }

  const text = [
    "New enquiry from the Therustiva website",
    "",
    `Name: ${name}`,
    `Email: ${email}`,
    "",
    "Message:",
    message
  ].join("\n");

  let resendResponse;
  try {
    resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: "Therustiva Website <hello@therustiva.com>",
        to: ["team@therustiva.com"],
        reply_to: email,
        subject: `Website enquiry from ${name}`,
        text
      })
    });
  } catch {
    return json({ error: "Email service is temporarily unavailable. Please try again." }, 502);
  }

  if (!resendResponse.ok) {
    return json({ error: "We couldn't send your enquiry right now. Please try again later." }, 502);
  }

  return json({ ok: true });
}
