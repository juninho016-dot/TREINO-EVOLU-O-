const { initializeApp } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const { getMessaging } = require("firebase-admin/messaging");
const { onValueCreated } = require("firebase-functions/v2/database");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onRequest } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const crypto = require("node:crypto");

initializeApp({
  databaseURL: "https://lc-unhas-e-beleza-default-rtdb.firebaseio.com",
});

const WHATSAPP_TOKEN = defineSecret("WHATSAPP_TOKEN");
const WHATSAPP_PHONE_NUMBER_ID = defineSecret("WHATSAPP_PHONE_NUMBER_ID");
const WHATSAPP_VERIFY_TOKEN = defineSecret("WHATSAPP_VERIFY_TOKEN");
const WHATSAPP_APP_SECRET = defineSecret("WHATSAPP_APP_SECRET");
const WHATSAPP_TEMPLATE_NAME = defineSecret("WHATSAPP_TEMPLATE_NAME");
const WHATSAPP_TEMPLATE_LANG = defineSecret("WHATSAPP_TEMPLATE_LANG");

const TZ = "America/Sao_Paulo";
const API_VERSION = "v23.0";
const db = () => getDatabase();

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return "55" + digits;
  return digits;
}

function appointmentDate(dateKey, timeKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !/^\d{2}:\d{2}$/.test(timeKey)) {
    throw new Error("Data ou horário inválido.");
  }
  // Matão/São Paulo usa UTC-03:00; o fuso é também fixado no agendador.
  return new Date(dateKey + "T" + timeKey + ":00-03:00");
}

function localDateKey(date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

function addDaysKey(dateKey, days) {
  const d = new Date(dateKey + "T12:00:00-03:00");
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}

function isDue(appointmentAt, now) {
  const minutes = (appointmentAt.getTime() - now) / 60000;
  // Scheduler roda a cada minuto; janela curta evita envio duplicado e tolera atraso.
  return minutes <= 120 && minutes > 118;
}

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

async function sendWhatsAppTemplate({ booking, date, time, token, phoneNumberId, templateName, language }) {
  const phone = normalizePhone(booking.phone);
  if (phone.length < 12 || phone.length > 13) throw new Error("Telefone inválido para WhatsApp.");
  const payload = {
    messaging_product: "whatsapp",
    to: phone,
    type: "template",
    template: {
      name: templateName,
      language: { code: language },
      components: [
        { type: "body", parameters: [
          { type: "text", text: String(booking.name || "Cliente") },
          { type: "text", text: date.split("-").reverse().join("/") },
          { type: "text", text: time },
          { type: "text", text: String(booking.service || "Atendimento") },
        ] },
        { type: "button", sub_type: "quick_reply", index: "0",
          parameters: [{ type: "payload", payload: "LC|SIM|" + date + "|" + time }] },
        { type: "button", sub_type: "quick_reply", index: "1",
          parameters: [{ type: "payload", payload: "LC|NAO|" + date + "|" + time }] },
      ],
    },
  };
  const response = await fetch("https://graph.facebook.com/" + API_VERSION + "/" + phoneNumberId + "/messages", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("WhatsApp API " + response.status + ": " + JSON.stringify(body));
  return body.messages && body.messages[0] ? body.messages[0].id : null;
}

exports.sendDueReminders = onSchedule({
  schedule: "every 1 minutes",
  timeZone: TZ,
  region: "southamerica-east1",
  timeoutSeconds: 120,
  memory: "256MiB",
  secrets: [WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TEMPLATE_NAME, WHATSAPP_TEMPLATE_LANG],
}, async () => {
  const token = WHATSAPP_TOKEN.value();
  const phoneNumberId = WHATSAPP_PHONE_NUMBER_ID.value();
  const templateName = WHATSAPP_TEMPLATE_NAME.value();
  const language = WHATSAPP_TEMPLATE_LANG.value() || "pt_BR";
  if (!token || !phoneNumberId || !templateName) {
    logger.warn("Lembretes desativados: configure as credenciais e o template aprovado do WhatsApp.");
    return;
  }

  const now = Date.now();
  const today = localDateKey(new Date(now));
  for (let day = 0; day <= 2; day++) {
    const date = addDaysKey(today, day);
    const snap = await db().ref("adminBookings/" + date).get();
    const records = snap.val() || {};
    for (const [time, booking] of Object.entries(records)) {
      if (!booking || booking.bookingStatus === "cancelled" || booking.attendanceStatus === "cancelled") continue;
      if (booking.reminderStatus === "sent" || booking.reminderStatus === "sending") continue;
      if (booking.whatsappOptIn !== true) continue;
      let at;
      try { at = appointmentDate(date, time); } catch (e) { logger.error("Reserva com data inválida", { date, time }); continue; }
      if (!isDue(at, now)) continue;

      const ref = db().ref("adminBookings/" + date + "/" + time);
      const claim = await ref.transaction(current => {
        if (!current || current.bookingStatus === "cancelled" || current.attendanceStatus === "cancelled") return;
        if (current.reminderStatus === "sent" || current.reminderStatus === "sending") return;
        if (current.whatsappOptIn !== true) return;
        return { ...current, reminderStatus: "sending", reminderAttemptAt: Date.now() };
      }, undefined, false);
      if (!claim.committed) continue;
      try {
        const messageId = await sendWhatsAppTemplate({
          booking: claim.snapshot.val(), date, time, token, phoneNumberId, templateName, language,
        });
        await ref.update({
          reminderStatus: "sent",
          reminderSentAt: Date.now(),
          whatsappMessageId: messageId || null,
        });
      } catch (error) {
        await ref.update({ reminderStatus: "failed", reminderError: String(error.message || error).slice(0, 500) });
        logger.error("Falha ao enviar lembrete", { date, time, error: String(error) });
      }
    }
  }
});

function extractReply(message) {
  const interactive = message && message.interactive;
  if (interactive && interactive.button_reply && interactive.button_reply.id) {
    return interactive.button_reply.id;
  }
  if (message && message.button && message.button.payload) return message.button.payload;
  return "";
}

async function resolveTypedReply(sender, answer) {
  const now = Date.now();
  const today = localDateKey(new Date(now));
  const matches = [];
  for (let day = 0; day <= 1; day++) {
    const date = addDaysKey(today, day);
    const snap = await db().ref("adminBookings/" + date).get();
    for (const [time, booking] of Object.entries(snap.val() || {})) {
      if (!booking || booking.reminderStatus !== "sent" || booking.bookingStatus === "cancelled") continue;
      if (normalizePhone(booking.phone) !== normalizePhone(sender)) continue;
      const at = appointmentDate(date, time).getTime();
      const minutesUntil = (at - now) / 60000;
      if (minutesUntil > 0 && minutesUntil <= 240) matches.push("LC|" + answer + "|" + date + "|" + time);
    }
  }
  return matches.length === 1 ? matches[0] : "";
}

async function handleReply(payload, sender) {
  const parts = String(payload || "").split("|");
  if (parts.length !== 4 || parts[0] !== "LC" || !["SIM", "NAO"].includes(parts[1])) return false;
  const [, answer, date, time] = parts;
  appointmentDate(date, time);
  const ref = db().ref("adminBookings/" + date + "/" + time);
  const snap = await ref.get();
  const booking = snap.val();
  if (!booking || normalizePhone(booking.phone) !== normalizePhone(sender)) return false;
  if (booking.reminderStatus !== "sent" || booking.bookingStatus === "cancelled") return false;
  const lock = await ref.child("replyProcessing").transaction(current => current ? undefined : {
    answer, sender: normalizePhone(sender), at: Date.now(),
  }, undefined, false);
  if (!lock.committed) return false;

  try {
    if (answer === "SIM") {
      await ref.update({
        attendanceStatus: "confirmed",
        confirmationReceivedAt: Date.now(),
        replyProcessing: null,
      });
      return true;
    }

    const uid = booking.ownerUid;
    const updates = {};
    updates["adminBookings/" + date + "/" + time + "/bookingStatus"] = "cancelled";
    updates["adminBookings/" + date + "/" + time + "/attendanceStatus"] = "cancelled";
    updates["adminBookings/" + date + "/" + time + "/cancelledAt"] = Date.now();
    updates["adminBookings/" + date + "/" + time + "/cancellationReason"] = "Cliente respondeu NÃO ao lembrete de 2 horas";
    updates["adminBookings/" + date + "/" + time + "/replyProcessing"] = null;
    updates["publicSlots/" + date + "/" + time] = null;
    if (uid) updates["privateBookings/" + uid + "/" + date + "/" + time] = null;
    await db().ref().update(updates);
    return true;
  } catch (error) {
    await ref.child("replyProcessing").remove().catch(() => {});
    throw error;
  }
}

exports.whatsappWebhook = onRequest({
  region: "southamerica-east1",
  timeoutSeconds: 30,
  memory: "256MiB",
  secrets: [WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET],
}, async (req, res) => {
  if (req.method === "GET") {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && safeEqual(token, WHATSAPP_VERIFY_TOKEN.value())) {
      res.status(200).send(challenge);
    } else {
      res.sendStatus(403);
    }
    return;
  }

  if (req.method !== "POST") { res.sendStatus(405); return; }
  const signature = req.get("x-hub-signature-256") || "";
  const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const expected = "sha256=" + crypto.createHmac("sha256", WHATSAPP_APP_SECRET.value()).update(raw).digest("hex");
  if (!safeEqual(signature, expected)) { res.sendStatus(401); return; }

  try {
    const entries = (req.body && req.body.entry) || [];
    for (const entry of entries) {
      for (const change of (entry.changes || [])) {
        const messages = (change.value && change.value.messages) || [];
        for (const message of messages) {
          let payload = extractReply(message);
          if (!payload && message.type === "text") {
            const textReply = String(message.text && message.text.body || "").trim().toLocaleUpperCase("pt-BR");
            if (textReply === "SIM") payload = await resolveTypedReply(message.from, "SIM");
            if (textReply === "NÃO" || textReply === "NAO") payload = await resolveTypedReply(message.from, "NAO");
          }
          if (!payload) continue;
          const accepted = await handleReply(payload, message.from);
          logger.info("Resposta do lembrete processada", { accepted, from: normalizePhone(message.from) });
        }
      }
    }
    res.sendStatus(200);
  } catch (error) {
    logger.error("Erro ao processar webhook WhatsApp", error);
    res.sendStatus(500);
  }
});


// Push notifications for new appointments (no SMS and no client-app flow changes).
const ADMIN_PHONE = "+5516999943251";
const PANEL_URL = "https://juninho016-dot.github.io/TREINO-EVOLU-O-/lc-unhas/admin.html";

function requireAdmin(request) {
  if (!request.auth || request.auth.token.phone_number !== ADMIN_PHONE) {
    throw new HttpsError("permission-denied", "Somente a profissional autorizada pode ativar avisos.");
  }
}

function pushTokenKey(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

exports.registerAdminPushToken = onCall({
  region: "southamerica-east1",
  timeoutSeconds: 30,
  memory: "256MiB",
}, async (request) => {
  requireAdmin(request);
  const token = String((request.data && request.data.token) || "").trim();
  if (token.length < 80 || token.length > 4096) {
    throw new HttpsError("invalid-argument", "Token de notificação inválido.");
  }
  const uid = request.auth.uid;
  const key = pushTokenKey(token);
  await db().ref("adminPushTokens/" + uid + "/" + key).set({
    token,
    updatedAt: Date.now(),
    platform: String((request.data && request.data.platform) || "web").slice(0, 40),
  });
  return { ok: true };
});

exports.notifyAdminNewBooking = onValueCreated({
  ref: "/adminBookings/{date}/{time}",
  region: "southamerica-east1",
  timeoutSeconds: 60,
  memory: "256MiB",
}, async (event) => {
  const booking = event.data && event.data.val();
  if (!booking) return;
  const date = String(event.params.date || "");
  const time = String(event.params.time || "");
  const title = "Novo agendamento • Painel LB";
  const body = (booking.name || "Cliente") + " — " + (booking.service || "Serviço") +
    " em " + date.split("-").reverse().join("/") + " às " + time;
  const tokenSnapshots = await db().ref("adminPushTokens").get();
  const targets = [];
  tokenSnapshots.forEach((userSnap) => {
    userSnap.forEach((tokenSnap) => {
      const value = tokenSnap.val();
      if (value && value.token) targets.push({
        token: value.token,
        path: "adminPushTokens/" + userSnap.key + "/" + tokenSnap.key,
      });
    });
  });
  if (!targets.length) {
    logger.info("Novo agendamento registrado; nenhum dispositivo ativou notificações push.", { date, time });
    return;
  }

  for (let i = 0; i < targets.length; i += 500) {
    const batch = targets.slice(i, i + 500);
    const result = await getMessaging().sendEachForMulticast({
      tokens: batch.map((item) => item.token),
      data: {
        title,
        body,
        date,
        time,
        url: PANEL_URL,
      },
      webpush: {
        headers: { TTL: "86400", Urgency: "high" },
        fcmOptions: { link: PANEL_URL },
      },
    });
    const removals = [];
    result.responses.forEach((response, index) => {
      if (!response.success) {
        const code = response.error && response.error.code;
        if (code === "messaging/registration-token-not-registered" ||
            code === "messaging/invalid-registration-token") {
          removals.push(db().ref(batch[index].path).remove());
        } else {
          logger.warn("Falha ao enviar push de novo agendamento.", {
            date, time, code: code || "unknown",
          });
        }
      }
    });
    if (removals.length) await Promise.all(removals);
  }
  logger.info("Push de novo agendamento processado.", { date, time, devices: targets.length });
});
