// Optional PawFind email notifications through Resend.
// Notifications are disabled until both environment variables are configured.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

export async function sendPawFindEnquiryNotification({ to, catName, fosterName, adopterName }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.PAWFIND_FROM_EMAIL || '').trim();
  if (!apiKey || !from || !to) return { sent: false, reason: 'not_configured' };
  const inboxUrl = new URL('/pawfind-inbox.html', process.env.PAWFIND_BASE_URL || 'https://www.ilovemeow.in').toString();
  const safeCat = escapeHtml(catName);
  const safeFoster = escapeHtml(fosterName);
  const safeAdopter = escapeHtml(adopterName);
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#34251f;line-height:1.6"><div style="background:#fff0e7;border-radius:18px;padding:24px"><p>🐾 Foster &amp; Adopt · I Love Meow</p><h1>A cat has a new adoption enquiry!</h1><p>Hi ${safeFoster},</p><p>${safeAdopter} is interested in adopting <strong>${safeCat}</strong>.</p><p>Log in to I Love Meow to read their message and contact details.</p><p><a href="${escapeHtml(inboxUrl)}" style="display:inline-block;background:#FF914D;color:white;text-decoration:none;padding:12px 18px;border-radius:24px">Open my Foster &amp; Adopt inbox</a></p></div><p style="font-size:12px;color:#777">This is an automatic notification. Please reply through your Foster &amp; Adopt enquiry details.</p></div>`;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `New adoption enquiry for ${String(catName || 'your cat')}`,
      html,
      text: `A new adoption enquiry has arrived for ${String(catName || 'your cat')}. Log in to read it: ${inboxUrl}`,
    }),
  });
  if (!response.ok) {
    console.warn(`[PawFind] Resend returned HTTP ${response.status}.`);
    return { sent: false, reason: 'provider_error' };
  }
  return { sent: true };
}
