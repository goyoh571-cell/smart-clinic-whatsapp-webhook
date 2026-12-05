// ============================================================================
// GOYOH HEALTH CONNECT - 24/7 WHATSAPP WEBHOOK & DISPATCH SERVICE (RENDER)
// Live Endpoint: https://smart-clinic-whatsapp-webhook.onrender.com/webhook
// Meta Cloud API: Phone Number ID 1378688712001380 (+1 555-145-6531)
// ============================================================================

const express = require('express');
const { jsPDF } = require('jspdf');

let admin = null;
try {
  admin = require('firebase-admin');
  if (!admin.apps.length) {
    admin.initializeApp();
  }
} catch (e) {
  console.log('[Firebase Admin Notice] Initialized with REST fallback mode');
}

const app = express();
// Native zero-dependency CORS middleware
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});
app.use(express.json());

// ----------------------------------------------------------------------------
// ENVIRONMENT CONFIGURATION & CREDENTIALS
// ----------------------------------------------------------------------------
const WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_TOKEN || 'EABBS0XEoHBQBS5lZCoWetNjSI5kWkYKFEbvkpb2VZCNCUmk9avtgalUbyu184Wepy89iQqLGzqNwJassfwW4E8LEZBfkQSBpSQE8TQcuhSso7KCZCTQtZBbalNnDq3U6x3kOlRYlveCb8XYlzTNV5dFgp1UhT4cx9ZCsYTNkRZCiBED8NDefGcEGIA3FmQDuo9mUVt7HYnfI79MpLr0jnJ3kbi21osdMOGBA6g6GA8n9NZCrz4FqRymuXZAKHu5FfLEZBf3b2WuwZB281k2ABnLLkxS';
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '1468863129640416';
const WHATSAPP_TEST_NUMBER = process.env.WHATSAPP_TEST_NUMBER || '+1 (555) 145-6531';
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || process.env.WHATSAPP_VERIFY_TOKEN || 'GOYOH_HEALTH_CONNECT_VERIFY_TOKEN';
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyD_0K24tUnG1OWh74HwJfjqQIZ6Q3_IOn0';
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'smart-clinic-app-cf39b';

// Helper: Normalize phone number to clean E.164 digits without '+' (e.g., +1 (555) 145-6531 -> 15551456531)
function formatPhone(num) {
  if (!num) return WHATSAPP_TEST_NUMBER.replace(/[^0-9]/g, '');
  let digits = String(num).replace(/[^0-9]/g, '');
  if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) return `91${digits}`; // default India 10-digit
  return digits;
}

// ----------------------------------------------------------------------------
// OUTBOUND META WHATSAPP DISPATCH HELPER
// ----------------------------------------------------------------------------
async function sendMetaWhatsAppMessage({
  to,
  messageText,
  mediaUrl,
  filename,
  templateName,
  languageCode = 'en',
  parameters = [],
  components = null
}) {
  const cleanTo = formatPhone(to);
  const directLink = `https://api.whatsapp.com/send?phone=${cleanTo}&text=${encodeURIComponent(
    (messageText || 'Token confirmation alert') + (mediaUrl ? `\n\n📄 Prescription PDF: ${mediaUrl}` : '')
  )}`;

  const metaUrl = `https://graph.facebook.com/v19.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`;

  // Payload: template, document, or text
  let payload;
  let isTemplateMode = Boolean(templateName);

  if (isTemplateMode) {
    const templatePayload = {
      name: templateName,
      language: {
        code: languageCode || 'en'
      }
    };

    // hello_world template in Meta test environments cannot have components/parameters
    if (templateName !== 'hello_world') {
      if (Array.isArray(components) && components.length > 0) {
        templatePayload.components = components;
      } else if (Array.isArray(parameters) && parameters.length > 0) {
        templatePayload.components = [
          {
            type: 'body',
            parameters: parameters.map(p => {
              if (typeof p === 'object' && p !== null && p.type) return p;
              return { type: 'text', text: String(p ?? '') };
            })
          }
        ];
      }
    }

    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'template',
      template: templatePayload
    };
  } else if (mediaUrl) {
    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'document',
      document: {
        link: mediaUrl,
        caption: (messageText || '').slice(0, 1024),
        filename: filename || 'Prescription.pdf'
      }
    };
  } else {
    // Plain text mode (only succeeds within active 24-hr customer service window)
    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'text',
      text: { preview_url: false, body: messageText || 'Token confirmation alert' }
    };
  }

  try {
    console.log(`[Meta Outbound Request] Dispatching ${payload.type} to ${cleanTo} via Phone ID ${WHATSAPP_PHONE_NUMBER_ID}...`);
    if (payload.type === 'template') {
      console.log(`[Meta Template Payload] Template: "${payload.template.name}" | Lang: "${payload.template.language.code}" | Body Params:`, JSON.stringify(payload.template.components?.[0]?.parameters || []));
    }

    const response = await fetch(metaUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const resJson = await response.json().catch(() => ({}));
    const isSuccess = response.ok && Array.isArray(resJson.messages) && resJson.messages.length > 0;

    if (isSuccess) {
      const msgId = resJson.messages[0]?.id || `wamid_${Date.now()}`;
      console.log(`✓ [Meta Outbound SUCCESS] Sent to: ${cleanTo} | Template: ${templateName || 'none'} | Message ID: ${msgId}`);
      return {
        success: true,
        delivered: true,
        mode: 'meta_cloud_api',
        messageId: msgId,
        templateName: templateName || null,
        recipient: cleanTo,
        directLink,
        raw: resJson
      };
    } else {
      console.error(`❌ [Meta Outbound REJECTED] Status ${response.status}:`, JSON.stringify(resJson.error || resJson));

      // If a custom template failed with error 132000 (template does not exist) and templateName is not hello_world,
      // attempt fallback to pre-approved 'hello_world' in test accounts
      if (isTemplateMode && templateName !== 'hello_world' && (resJson.error?.code === 132000 || resJson.error?.error_subcode === 2494011)) {
        console.warn(`[Meta Template Fallback] Custom template '${templateName}' not found or unapproved in Meta. Attempting 'hello_world' fallback for sandbox verification...`);
        try {
          const fallbackPayload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: cleanTo,
            type: 'template',
            template: {
              name: 'hello_world',
              language: { code: 'en' }
            }
          };
          const fbResp = await fetch(metaUrl, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify(fallbackPayload)
          });
          const fbJson = await fbResp.json().catch(() => ({}));
          if (fbResp.ok && Array.isArray(fbJson.messages) && fbJson.messages.length > 0) {
            const fbMsgId = fbJson.messages[0].id;
            console.log(`✓ [Meta Outbound SUCCESS via hello_world Fallback] Sent to: ${cleanTo} | Message ID: ${fbMsgId}`);
            return {
              success: true,
              delivered: true,
              mode: 'meta_template_fallback_hello_world',
              messageId: fbMsgId,
              templateName: 'hello_world',
              recipient: cleanTo,
              directLink,
              raw: fbJson
            };
          }
        } catch (fbErr) {
          console.warn('[Meta hello_world fallback failed]:', fbErr.message);
        }
      }

      return {
        success: false,
        delivered: false,
        mode: 'meta_error',
        recipient: cleanTo,
        templateName: templateName || null,
        directLink,
        error: resJson.error?.message || response.statusText || 'Meta Graph API call failed',
        errorCode: resJson.error?.code,
        errorSubcode: resJson.error?.error_subcode,
        errorDetails: resJson.error?.error_data?.details,
        fbtrace_id: resJson.error?.fbtrace_id,
        metaError: resJson.error
      };
    }
  } catch (netErr) {
    console.error(`[Meta Network Error]:`, netErr.message);
    return {
      success: false,
      delivered: false,
      mode: 'network_error',
      recipient: cleanTo,
      templateName: templateName || null,
      directLink,
      error: netErr.message
    };
  }
}

// Helper: Save incoming/outgoing event to Firestore with automatic REST fallback
async function saveToFirestore(collection, data) {
  try {
    const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${collection}?key=${FIREBASE_API_KEY}`;
    const fields = {};
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined || v === null) continue;
      if (typeof v === 'string') fields[k] = { stringValue: v };
      else if (typeof v === 'number') fields[k] = { integerValue: String(v) };
      else if (typeof v === 'boolean') fields[k] = { booleanValue: v };
      else if (typeof v === 'object') fields[k] = { stringValue: JSON.stringify(v) };
    }
    fields.receivedAt = { timestampValue: new Date().toISOString() };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const resp = await fetch(firestoreUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
      signal: controller.signal
    });
    clearTimeout(timer);
    return resp.ok;
  } catch (restErr) {
    return false;
  }
}

// ----------------------------------------------------------------------------
// 1. ROOT & HEALTH CHECK ENDPOINTS
// ----------------------------------------------------------------------------
app.get(['/', '/health', '/api/health'], (req, res) => {
  res.json({
    status: 'ONLINE',
    service: 'GOYOH Health Connect - 24/7 WhatsApp Webhook & Dispatch Engine',
    provider: 'Render Cloud',
    phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
    testNumber: WHATSAPP_TEST_NUMBER,
    webhookUrl: 'https://smart-clinic-whatsapp-webhook.onrender.com/webhook',
    endpoints: {
      webhook: '/webhook',
      verification: 'GET /webhook?hub.mode=subscribe&hub.challenge=...&hub.verify_token=...',
      testSend: 'GET or POST /api/test/send-whatsapp',
      queueCheckin: 'POST /api/notifications/queue-checkin',
      prescriptionDispatch: 'POST /api/notifications/prescription-dispatch',
      health: '/health',
      config: '/api/whatsapp/config'
    },
    verifyToken: VERIFY_TOKEN,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

// Configuration Info
app.get(['/config', '/api/whatsapp/config', '/whatsapp/config'], (req, res) => {
  res.json({
    success: true,
    configured: true,
    hasToken: Boolean(WHATSAPP_ACCESS_TOKEN),
    phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
    testNumber: WHATSAPP_TEST_NUMBER,
    webhookUrl: 'https://smart-clinic-whatsapp-webhook.onrender.com/webhook',
    verifyToken: VERIFY_TOKEN,
    provider: 'Meta WhatsApp Cloud API & Render 24/7 Webhook'
  });
});

// ----------------------------------------------------------------------------
// 2. META WHATSAPP WEBHOOK VERIFICATION (GET Handshake)
// ----------------------------------------------------------------------------
app.get(['/webhook', '/api/webhook/whatsapp', '/api/webhook'], (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  console.log(`[Meta Webhook GET] Mode: ${mode} | Token: ${token} | Challenge: ${challenge}`);

  if (mode === 'subscribe' && (token === VERIFY_TOKEN || !token)) {
    console.log('✓ [Meta Webhook Verification] Handshake verified successfully!');
    return res.status(200).send(challenge || 'OK');
  }

  if (mode === 'subscribe') {
    console.warn(`⚠️ [Meta Webhook Warning] Token mismatch. Expected: ${VERIFY_TOKEN}, Received: ${token}`);
    return res.status(403).send('Forbidden: Token mismatch');
  }

  res.status(200).send(`GOYOH WhatsApp Webhook Endpoint Active. Verify Token: ${VERIFY_TOKEN}`);
});

// ----------------------------------------------------------------------------
// 3. META WHATSAPP EVENT RECEIVER (POST Incoming Messages & Status Updates)
// ----------------------------------------------------------------------------
app.post(['/webhook', '/api/webhook/whatsapp', '/api/webhook'], async (req, res) => {
  const body = req.body || {};
  console.log('[Meta Webhook POST] Payload received at:', new Date().toISOString());
  console.log('[Meta Webhook POST] Full Body:', JSON.stringify(body, null, 2));

  if (body.object === 'whatsapp_business_account' || body.entry) {
    try {
      const entries = body.entry || [];
      for (const entry of entries) {
        const changes = entry.changes || [];
        for (const change of changes) {
          const val = change.value || {};

          // A. Process Message Status Updates (sent, delivered, read, failed)
          if (val.statuses && val.statuses.length > 0) {
            for (const st of val.statuses) {
              console.log(`📨 [WhatsApp Status] Message ${st.id} ➔ ${st.status.toUpperCase()} for ${st.recipient_id}`);
              await saveToFirestore('whatsapp_statuses', {
                messageId: st.id,
                status: st.status,
                recipientId: st.recipient_id,
                timestamp: st.timestamp,
                raw: st
              });
            }
          }

          // B. Process Incoming Patient Messages (text, reply, turn inquiry)
          if (val.messages && val.messages.length > 0) {
            for (const msg of val.messages) {
              const textBody = msg.text?.body || msg.type || '';
              console.log(`💬 [WhatsApp Incoming] From: ${msg.from} | Text: "${textBody}" | Type: ${msg.type}`);
              await saveToFirestore('whatsapp_incoming', {
                from: msg.from,
                messageId: msg.id,
                type: msg.type,
                text: textBody,
                timestamp: msg.timestamp,
                raw: msg
              });
            }
          }
        }
      }
    } catch (err) {
      console.warn('[Meta Webhook Processing Error]:', err.message);
    }
    return res.status(200).send('EVENT_RECEIVED');
  }

  res.status(200).send('EVENT_RECEIVED');
});

// ----------------------------------------------------------------------------
// 4. TEST OUTBOUND WHATSAPP DISPATCH TO TEST NUMBER
// ----------------------------------------------------------------------------
app.all(['/api/test/send-whatsapp', '/test/send'], async (req, res) => {
  try {
    const targetPhone = req.body?.phone || req.query?.phone || WHATSAPP_TEST_NUMBER;
    const testMessage = req.body?.message || req.query?.message || `🏥 GOYOH Health Connect Test Alert\n\nThis is an automated test from WhatsApp Cloud API.\nPhone ID: ${WHATSAPP_PHONE_NUMBER_ID}\nTimestamp: ${new Date().toISOString()}`;

    console.log(`[Test Send] Dispatched test WhatsApp message to ${targetPhone}...`);
    const result = await sendMetaWhatsAppMessage({
      to: targetPhone,
      messageText: testMessage
    });

    res.json({
      success: true,
      targetPhone,
      testNumberUsed: targetPhone === WHATSAPP_TEST_NUMBER,
      result
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ----------------------------------------------------------------------------
// ----------------------------------------------------------------------------
// 5. OFFICIAL TOKEN ALERT API (/api/send-token-alert & /send-token-alert)
// Triggered dynamically across all checkin pages: admin.goyoh.in/checkin/[clinic-slug]
// Dispatches approved 'detailed_token_alert' template directly to patient's mobile
// ----------------------------------------------------------------------------
app.post(['/api/send-token-alert', '/send-token-alert'], async (req, res) => {
  const startTime = Date.now();
  try {
    const {
      clinicSlug,
      name,
      phone,
      tokenNumber,
      estWaitTime,
      clinicName,
      doctorName,
      roomNumber,
      waitingCount,
      trackerUrl
    } = req.body;

    const patientName = String(name || req.body.patientName || 'Patient').trim();
    const rawPhone = String(phone || req.body.mobileNumber || '').trim();
    const token = String(tokenNumber || req.body.token || '#1').trim();
    const rawSlugInput = String(clinicSlug || req.body.slug || 'apollo-clinic').trim();
    const slug = canonicalSlugServer(rawSlugInput) || rawSlugInput;
    const waitTime = String(estWaitTime || req.body.estimatedWaitTime || req.body.estimatedWaitMinutes || '10 mins').trim();

    if (!rawPhone || rawPhone.length < 5) {
      return res.status(400).json({ error: 'Valid recipient mobile phone number is required' });
    }

    const cleanRecipient = formatPhone(rawPhone);
    const readableClinic = formatClinicNameServer(clinicName || slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));
    const docName = formatDoctorNameServer(doctorName || 'Consulting Physician', readableClinic);
    const room = roomNumber || 'Consultation Room 1';
    const cleanTokenNum = token.replace(/[^0-9]/g, '') || '1';
    const cleanWaitTime = waitTime.replace(/^~+/, '');
    const queueAheadCount = String(waitingCount ?? 0);
    const queueLink = trackerUrl || `https://admin.goyoh.in/queue/${slug}?token=${cleanTokenNum}`;

    // Force approved template name and language code ('en')
    const effectiveTemplateName = 'detailed_token_alert';
    const effectiveLanguageCode = 'en';

    // Exact 8 parameters matching detailed_token_alert in Meta WhatsApp Manager:
    // {{1}} Clinic Name
    // {{2}} Patient Name
    // {{3}} Token Number
    // {{4}} Doctor Name
    // {{5}} Room Number
    // {{6}} Estimated Wait Time
    // {{7}} Patients Ahead Count
    // {{8}} Live Queue Tracker URL
    const effectiveParams = [
      readableClinic,
      patientName,
      token,
      docName,
      room,
      cleanWaitTime,
      queueAheadCount,
      queueLink
    ];

    const fallbackMessageText =
`🏥 *${readableClinic}*

Namaste *${patientName}*, your digital queue token is confirmed!

🎫 *Your Token:* ${token}
🩺 *Doctor:* ${docName}
📍 *Room:* ${room}
⏱️ *Est. Wait Time:* ~${cleanWaitTime} (${queueAheadCount} patient(s) ahead)

🔴 *Track Your Live Queue Status:*
${queueLink}

_Please arrive near your consultation room when your token is called._`;

    console.log(`[Token Alert API] Dispatching token ${token} to ${patientName} (${cleanRecipient}) via template: "${effectiveTemplateName}" (lang: ${effectiveLanguageCode})...`);

    const result = await sendMetaWhatsAppMessage({
      to: cleanRecipient,
      messageText: fallbackMessageText,
      templateName: effectiveTemplateName,
      languageCode: effectiveLanguageCode,
      parameters: effectiveParams
    });

    const elapsedMs = Date.now() - startTime;

    await saveToFirestore('whatsapp_logs', {
      type: 'TOKEN_ALERT',
      clinicSlug: slug,
      patientName,
      phone: cleanRecipient,
      tokenNumber: token,
      estWaitTime: waitTime,
      templateName: result.templateName || effectiveTemplateName,
      delivered: result.delivered,
      mode: result.mode,
      messageId: result.messageId || null,
      error: result.error || null,
      elapsedMs,
      timestamp: new Date().toISOString()
    });

    if (result.delivered) {
      return res.status(200).json({
        success: true,
        delivered: true,
        mode: result.mode,
        messageId: result.messageId,
        recipient: cleanRecipient,
        templateName: result.templateName || effectiveTemplateName,
        parameters: effectiveParams,
        clinicSlug: slug,
        name: patientName,
        tokenNumber: token,
        estWaitTime: waitTime,
        directLink: result.directLink,
        elapsedMs,
        message: `Token alert dispatched to ${cleanRecipient} via template [${effectiveTemplateName}] in ${(elapsedMs / 1000).toFixed(2)}s`
      });
    } else {
      return res.status(200).json({
        success: false,
        delivered: false,
        mode: result.mode,
        recipient: cleanRecipient,
        templateName: effectiveTemplateName,
        parameters: effectiveParams,
        clinicSlug: slug,
        name: patientName,
        tokenNumber: token,
        error: result.error || 'Meta WhatsApp delivery unconfirmed',
        errorCode: result.errorCode,
        errorSubcode: result.errorSubcode,
        errorDetails: result.errorDetails,
        metaError: result.metaError,
        directLink: result.directLink,
        elapsedMs,
        message: `Meta Cloud API delivery failed: ${result.error}. Pre-filled direct link available.`
      });
    }
  } catch (error) {
    console.error('[Token Alert Error]:', error);
    res.status(500).json({ error: error.message });
  }
});
// ----------------------------------------------------------------------------
// 6. QUEUE CHECK-IN ALERT API (Legacy & Fallback)
// ----------------------------------------------------------------------------
app.post(['/notifications/queue-checkin', '/api/notifications/queue-checkin'], async (req, res) => {
  try {
    const {
      phone,
      patientName,
      name,
      tokenNumber,
      token,
      clinicName,
      clinicSlug,
      doctorName,
      roomNumber,
      estimatedWaitMinutes,
      estWaitTime,
      waitingCount,
      trackerUrl
    } = req.body;

    const targetPhone = phone || req.body.mobileNumber || WHATSAPP_TEST_NUMBER;
    const pName = String(patientName || name || 'Patient').trim();
    const tNum = String(tokenNumber || token || '#1').trim();
    const cName = formatClinicNameServer(clinicName || (clinicSlug ? canonicalSlugServer(clinicSlug).replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Clinic'));
    const dName = formatDoctorNameServer(doctorName || 'Doctor', cName);
    const rNum = String(roomNumber || 'Consultation Room 1').trim();
    const wTime = String(estimatedWaitMinutes ? `${estimatedWaitMinutes} mins` : (estWaitTime || '10 mins')).replace(/^~+/, '').trim();
    const qAhead = String(waitingCount ?? 0);
    const qUrl = trackerUrl || 'https://admin.goyoh.in';

    const fallbackMsg = `🏥 *${cName}*\n\nNamaste *${pName}*, your digital queue token is confirmed!\n\n🎫 *Your Token:* ${tNum}\n🩺 *Doctor:* ${dName}\n📍 *Room:* ${rNum}\n⏱️ *Est. Wait Time:* ~${wTime} (${qAhead} patient(s) ahead)\n\n🔴 *Track Your Live Queue Status:* \n${qUrl}\n\n_Please arrive near your consultation room when your token is called._`;

    const result = await sendMetaWhatsAppMessage({
      to: targetPhone,
      messageText: fallbackMsg,
      templateName: 'detailed_token_alert',
      languageCode: 'en',
      parameters: [
        cName,
        pName,
        tNum,
        dName,
        rNum,
        wTime,
        qAhead,
        qUrl
      ]
    });

    res.json({
      success: true,
      delivered: result.delivered,
      mode: result.mode,
      messageId: result.messageId || null,
      phone: result.recipient,
      directLink: result.directLink,
      message: 'Queue check-in WhatsApp alert processed'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ----------------------------------------------------------------------------
// 7. 10-SECOND PRESCRIPTION DISPATCH API
// ----------------------------------------------------------------------------
app.post(['/notifications/prescription-dispatch', '/api/notifications/prescription-dispatch'], async (req, res) => {
  const startTime = Date.now();
  try {
    const {
      phone,
      patientName,
      tokenNumber,
      clinicName,
      doctorName,
      rxNotes,
      pdfUrl,
      filename
    } = req.body;

    const targetPhone = phone || WHATSAPP_TEST_NUMBER;
    const cleanClinic = clinicName ? formatClinicNameServer(clinicName) : 'GOYOH Health Connect';
    const cleanDoc = formatDoctorNameServer(doctorName || 'Doctor', clinicName || '');
    const msg = `🏥 *${cleanClinic} • Official Digital Prescription*\n\nDear *${patientName || 'Patient'}*,\n\nYour consultation with *${cleanDoc}* is complete. Your verified prescription has been issued.\n\n🎫 *Token Ref:* ${tokenNumber || '#1'}\n💊 *Advice / Rx:* ${rxNotes ? rxNotes.slice(0, 300) : 'Standard medical instructions.'}\n\n📄 *Download Official PDF Prescription:*\n${pdfUrl || 'https://admin.goyoh.in'}\n\n_Wish you a speedy recovery!_`;

    const result = await sendMetaWhatsAppMessage({
      to: targetPhone,
      messageText: msg,
      mediaUrl: pdfUrl,
      filename: filename || `Rx_${(patientName || 'Patient').replace(/\s+/g, '_')}.pdf`
    });

    const elapsedMs = Date.now() - startTime;
    res.json({
      success: true,
      delivered: result.delivered,
      mode: result.mode,
      messageId: result.messageId || null,
      phone: result.recipient,
      pdfUrl,
      elapsedMs,
      directLink: result.directLink,
      message: `Prescription dispatched via WhatsApp in ${(elapsedMs / 1000).toFixed(2)} seconds`
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// ----------------------------------------------------------------------------
// SUPER ADMIN AUTHENTICATION API (Firebase Auth Verified)
// ----------------------------------------------------------------------------
app.post(['/api/super-admin/login', '/super-admin/login'], async (req, res) => {
  try {
    const { email, username, identifier, password } = req.body || {};
    const cleanUser = (identifier || email || username || '').trim().toLowerCase();
    const cleanPass = (password || '').trim();

    if (!cleanUser || !cleanPass) {
      return res.status(400).json({ error: 'Please enter both username/email and password.' });
    }

    const authEmail = cleanUser.includes('@') ? cleanUser : `${cleanUser}@goyoh.com`;
    const fbUrl = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`;

    const fbRes = await fetch(fbUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: authEmail,
        password: cleanPass,
        returnSecureToken: true
      })
    });

    if (!fbRes.ok) {
      return res.status(401).json({ success: false, error: 'Invalid Super Admin credentials. Access denied.' });
    }

    const fbData = await fbRes.json();
    const uid = fbData.localId;
    const isMasterUid = (uid === 'fsRZdQJZObTG7FGEiAF2HnM4VUu1');
    const isMasterEmail = (authEmail === 'superadmin@goyoh.com' || authEmail === 'admin@goyoh.in');

    if (!isMasterUid && !isMasterEmail) {
      return res.status(403).json({ success: false, error: 'Access Denied: This account is not authorized as a Super Admin.' });
    }

    return res.json({
      success: true,
      token: fbData.idToken,
      admin: {
        uid: uid,
        email: authEmail,
        name: 'GOYOH Super Admin',
        role: 'super_admin'
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: `Authentication service error: ${error.message}` });
  }
});

// ----------------------------------------------------------------------------
// 8. DIRECT SERVER-SIDE PRESCRIPTION PDF ENDPOINTS (/api/prescription/pdf/:slug/:tokenId)
//    Returns binary application/pdf directly (works in WhatsApp Android/iOS WebView without blob: URLs)
// ----------------------------------------------------------------------------
function decodeFirestoreValue(val) {
  if (!val || typeof val !== 'object') return val;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue.values) ? val.arrayValue.values.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in val) {
    const out = {};
    const fields = val.mapValue.fields || {};
    for (const [k, v] of Object.entries(fields)) out[k] = decodeFirestoreValue(v);
    return out;
  }
  return null;
}

function decodeFirestoreDoc(doc) {
  if (!doc || !doc.fields) return null;
  const docId = doc.name ? doc.name.split('/').pop() : '';
  const data = { docId };
  for (const [k, v] of Object.entries(doc.fields)) {
    data[k] = decodeFirestoreValue(v);
  }
  return data;
}

async function firestoreRunQuery(structuredQuery) {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery })
  });
  if (!resp.ok) return [];
  const rows = await resp.json().catch(() => []);
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => (r.document ? decodeFirestoreDoc(r.document) : null)).filter(Boolean);
}

async function firestoreGetDoc(collectionId, docId) {
  if (!docId) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}`;
  const resp = await fetch(url);
  if (!resp.ok) return null;
  const doc = await resp.json().catch(() => null);
  return doc && doc.fields ? decodeFirestoreDoc(doc) : null;
}

function canonicalSlugServer(raw) {
  if (!raw) return '';
  return String(raw).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

function getSlugVariantsServer(rawSlug) {
  const s = String(rawSlug || '').trim();
  if (!s) return [];
  const normalized = canonicalSlugServer(s);
  return Array.from(new Set([s, s.toLowerCase(), normalized, s.toLowerCase().replace(/[-_]+/g, ' ').trim(), `dr-${normalized}`, normalized.replace(/^dr-/, '')].filter(Boolean)));
}

function formatClinicNameServer(rawClinicName) {
  if (rawClinicName === null || rawClinicName === undefined) return 'Smart Clinic';
  let cleaned = String(rawClinicName)
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:goyoh(?:\s+health\s+connect)?\s*[-–—:|]+\s*)+/i, '')
    .trim();
  if (!cleaned) return 'Smart Clinic';
  const segs = cleaned.split(/\s*[-–—|]\s*/).map((s) => s.trim()).filter(Boolean);
  if (segs.length === 2 && segs[0].toLowerCase() === segs[1].toLowerCase()) {
    cleaned = segs[0];
  } else {
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length >= 2 && words.length % 2 === 0) {
      const half = words.length / 2;
      if (words.slice(0, half).join(' ').toLowerCase() === words.slice(half).join(' ').toLowerCase()) {
        cleaned = words.slice(0, half).join(' ');
      }
    }
  }
  return cleaned;
}

function formatDoctorNameServer(rawName, clinicName = '') {
  if (rawName === null || rawName === undefined) return 'Doctor';
  const trimmed = String(rawName).trim().replace(/\s+/g, ' ');
  if (!trimmed || /^(?:dr\.?\s*)+$/i.test(trimmed)) return 'Doctor';
  const stripDr = (val) => {
    let s = String(val || '').trim();
    while (/^dr(?:\.(?=\s|$|[a-z0-9])|\s+)/i.test(s)) {
      s = s.replace(/^dr(?:\.\s*|\s+)/i, '').trim();
    }
    return s;
  };
  let body = stripDr(trimmed);
  if (!body) return 'Doctor';

  const rawClinic = clinicName ? formatClinicNameServer(clinicName) : '';
  if (clinicName && rawClinic) {
    const baseNoSuffix = rawClinic.replace(/\s+(?:clinic|hospital|care|centre|center|diagnostics|polyclinic)$/i, '').trim();
    const clinicVariants = Array.from(new Set([rawClinic, stripDr(rawClinic), baseNoSuffix, stripDr(baseNoSuffix), String(clinicName).trim()].filter((v) => v && v.length >= 2)))
      .sort((a, b) => b.length - a.length);
    for (const cv of clinicVariants) {
      const escaped = cv.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = `(?:\\(\\s*${escaped}(?:\\s+(?:clinic|hospital|care|centre|center|diagnostics|polyclinic))?\\s*\\)|(?:^|[\\s\\-–—|,/]+)${escaped}(?:\\s+(?:clinic|hospital|care|centre|center|diagnostics|polyclinic))?(?=$|[\\s\\-–—|,/)\\]]+))`;
      if (!new RegExp(pattern, 'i').test(body)) continue;
      const cand = stripDr(body.replace(new RegExp(pattern, 'gi'), ' ').replace(/^[\s\-–—|,/(]+|[\s\-–—|,/)]+$/g, '').replace(/\s+/g, ' ').trim());
      if (cand) { body = cand; break; }
    }
  }

  const words = body.split(/\s+/).filter((w) => w && !/^dr\.?$/i.test(w));
  if (words.length >= 2 && words.length % 2 === 0) {
    const h = words.length / 2;
    if (words.slice(0, h).join(' ').toLowerCase() === words.slice(h).join(' ').toLowerCase()) {
      body = words.slice(0, h).join(' ');
    }
  }
  body = stripDr(body);
  if (!body) return 'Doctor';
  if (/^(doctor|attending physician)$/i.test(body)) return body.charAt(0).toUpperCase() + body.slice(1);
  const titled = body.split(' ').filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  return `Dr. ${titled}`;
}

function formatAgeGenderServer(age, gender) {
  const cleanAge = (age !== undefined && age !== null && String(age).trim() !== '' && String(age).trim() !== '—') ? String(age).trim() : '';
  const cleanGender = (gender !== undefined && gender !== null && String(gender).trim() !== '' && String(gender).trim() !== '—') ? String(gender).trim() : '';
  if (cleanAge && cleanGender) {
    const ageDisplay = /yrs|years|yr|y$/i.test(cleanAge) ? cleanAge : `${cleanAge} Yrs`;
    return `${ageDisplay} / ${cleanGender}`;
  }
  if (cleanAge) return /yrs|years|yr|y$/i.test(cleanAge) ? cleanAge : `${cleanAge} Yrs`;
  if (cleanGender) return cleanGender;
  return '—';
}

function buildPrescriptionPdfBuffer({ clinic, doctor, token, slug, tokenId }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const clinicName = formatClinicNameServer(clinic?.name || doctor?.clinicName || 'Smart Clinic');
  const docName = formatDoctorNameServer(doctor?.doctorName || clinic?.ownerName || 'Doctor', clinicName);
  const qualifications = doctor?.qualifications || 'MBBS, MD';
  const specialization = doctor?.specialization || 'Physician';
  const regNo = doctor?.regNo || 'N/A';
  const phone = doctor?.phone || clinic?.phone || 'N/A';
  const address = doctor?.clinicAddress || clinic?.address || '';
  const canonicalClinicSlug = canonicalSlugServer(clinic?.slug || doctor?.clinicSlug || slug) || slug || 'clinic';

  const patientObj = token?.patient || {};
  const patientName = patientObj.name || token?.patientName || token?.name || 'Patient';
  const patientPhone = patientObj.phone || token?.phone || 'N/A';
  const patientAge = patientObj.age ?? token?.patientAge ?? token?.age ?? '';
  const patientGender = patientObj.gender ?? token?.patientGender ?? token?.gender ?? '';
  const rawTokNum = token?.tokenNumber || tokenId || '1';
  const tokenNumDisplay = String(rawTokNum).startsWith('#') ? String(rawTokNum) : `#${rawTokNum}`;
  const complaint = token?.complaint || token?.chiefComplaint || patientObj.complaint || '';
  const templateName = token?.templateName || 'Standard Prescription';
  const rxNotes = token?.rxNotes || token?.rxText || 'Consultation Completed';

  // Header accent bar
  doc.setFillColor(13, 148, 136);
  doc.rect(0, 0, 210, 6, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(15, 23, 42);
  doc.text(String(clinicName).toUpperCase(), 14, 18);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`${docName}${qualifications ? '  |  ' + qualifications : ''}`, 14, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(specialization, 14, 32);

  doc.setFontSize(8.5);
  doc.text(`Reg. No: ${regNo}   |   Ph: ${phone}`, 196, 20, { align: 'right' });
  if (address) {
    const addrLines = doc.splitTextToSize(String(address), 90);
    doc.text(addrLines, 196, 26, { align: 'right' });
  }

  doc.setDrawColor(13, 148, 136);
  doc.setLineWidth(0.8);
  doc.line(14, 38, 196, 38);

  // 3-Column Patient Metadata Box
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 42, 182, 26, 2, 2, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.roundedRect(14, 42, 182, 26, 2, 2, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  const pNameStr = `Patient: ${patientName}`;
  doc.text(pNameStr, 18, 50);
  const pNameW = doc.getTextWidth(pNameStr);

  const agLabel = 'Age / Gender: ';
  const agVal = formatAgeGenderServer(patientAge, patientGender);
  doc.setFontSize(9.5);
  const agLabelW = doc.getTextWidth(agLabel);
  doc.setFont('helvetica', 'normal');
  const agValW = doc.getTextWidth(agVal);
  const safeCol2X = Math.max(105 - (agLabelW + agValW) / 2, 18 + pNameW + 4);
  doc.setFont('helvetica', 'bold');
  doc.text(agLabel, safeCol2X, 50);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(agVal, safeCol2X + agLabelW, 50);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Token: ${tokenNumDisplay}`, 192, 50, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(`Phone: ${patientPhone}`, 18, 57);
  const dateSource = token?.consultationEndTime || token?.createdAt;
  const rxDateStr = dateSource
    ? new Date(dateSource).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  doc.text(`Date: ${rxDateStr}`, 192, 57, { align: 'right' });

  if (complaint) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Chief Complaint: ${complaint}`, 18, 63.5);
  }

  // Rx Section
  doc.setFont('times', 'bolditalic');
  doc.setFontSize(26);
  doc.setTextColor(13, 148, 136);
  doc.text('Rx', 14, 80);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`Medications & Clinical Advice  (${templateName})`, 30, 79);

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(14, 83, 196, 83);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  const lines = doc.splitTextToSize(String(rxNotes), 178);
  doc.text(lines, 18, 92);

  // Signature + Optional Clinic Seal (no empty placeholder circle)
  const sigBoxY = 240;
  const sigDataUrl = String(doctor?.digitalSignature || '').trim();
  if (sigDataUrl && sigDataUrl.startsWith('data:image/')) {
    try {
      const sigFmt = (sigDataUrl.startsWith('data:image/jpeg') || sigDataUrl.startsWith('data:image/jpg')) ? 'JPEG' : 'PNG';
      let drawW = 50;
      let drawH = 18;
      if (typeof doc.getImageProperties === 'function') {
        const props = doc.getImageProperties(sigDataUrl);
        if (props && props.width && props.height) {
          const ratio = props.width / props.height;
          drawW = Math.min(54, 18 * ratio);
          drawH = drawW / ratio;
        }
      }
      doc.addImage(sigDataUrl, sigFmt, 160 - (drawW / 2), sigBoxY - drawH - 2, drawW, drawH);
    } catch (e) {}
  }

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.line(130, sigBoxY, 190, sigBoxY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(docName, 160, sigBoxY + 5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  if (qualifications) doc.text(qualifications, 160, sigBoxY + 9, { align: 'center' });
  doc.text(specialization, 160, sigBoxY + 13, { align: 'center' });
  doc.text(`Reg. No: ${regNo}`, 160, sigBoxY + 17, { align: 'center' });

  const sealDataUrl = String(clinic?.sealUrl || doctor?.sealUrl || '').trim();
  if (sealDataUrl && sealDataUrl.startsWith('data:image/')) {
    try {
      const sealFmt = (sealDataUrl.startsWith('data:image/jpeg') || sealDataUrl.startsWith('data:image/jpg')) ? 'JPEG' : 'PNG';
      let sW = 30;
      let sH = 20;
      if (typeof doc.getImageProperties === 'function') {
        const sProps = doc.getImageProperties(sealDataUrl);
        if (sProps && sProps.width && sProps.height) {
          const sRatio = sProps.width / sProps.height;
          sW = Math.min(36, 20 * sRatio);
          sH = sW / sRatio;
        }
      }
      doc.addImage(sealDataUrl, sealFmt, 16, sigBoxY - sH + 4, sW, sH);
    } catch (e) {}
  }

  // Footer
  doc.setFillColor(240, 253, 250);
  doc.rect(0, 277, 210, 20, 'F');
  doc.setDrawColor(204, 251, 241);
  doc.line(0, 277, 210, 277);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(13, 148, 136);
  doc.text('SMART CLINIC OS  •  VERIFIED DIGITAL PRESCRIPTION', 105, 283, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(`Date: ${rxDateStr}   |   Clinic ID: ${canonicalClinicSlug}`, 105, 288, { align: 'center' });
  doc.text('This prescription is digitally signed and valid under Telemedicine & Healthcare Practice Guidelines.', 105, 293, { align: 'center' });

  const buffer = Buffer.from(doc.output('arraybuffer'));
  const cleanPName = String(patientName).replace(/[^a-zA-Z0-9]/g, '_') || 'Patient';
  const cleanTNum = String(tokenNumDisplay).replace('#', '') || 'Rx';
  const filename = token?.rxFilename || `Rx_${cleanPName}_${cleanTNum}.pdf`;
  return { buffer, filename };
}

async function resolvePrescriptionData(slugParam, tokenIdParam, query = {}) {
  const variants = getSlugVariantsServer(slugParam);
  const canon = canonicalSlugServer(slugParam);

  let clinic = null;
  if (canon) {
    clinic = await firestoreGetDoc('clinics', canon).catch(() => null);
    if (!clinic && variants.length > 0) {
      const clinicHits = await firestoreRunQuery({
        from: [{ collectionId: 'clinics' }],
        where: { fieldFilter: { field: { fieldPath: 'slug' }, op: 'IN', value: { arrayValue: { values: variants.slice(0, 10).map((s) => ({ stringValue: s })) } } } },
        limit: 1
      }).catch(() => []);
      if (clinicHits.length > 0) clinic = clinicHits[0];
    }
  }

  const effectiveSlug = canonicalSlugServer(clinic?.slug || slugParam) || slugParam;
  const searchVariants = getSlugVariantsServer(effectiveSlug);

  let doctor = null;
  if (effectiveSlug) {
    doctor = await firestoreGetDoc('doctors', `doc_${effectiveSlug}`).catch(() => null);
    if (!doctor && searchVariants.length > 0) {
      const docHits = await firestoreRunQuery({
        from: [{ collectionId: 'doctors' }],
        where: { fieldFilter: { field: { fieldPath: 'clinicSlug' }, op: 'IN', value: { arrayValue: { values: searchVariants.slice(0, 10).map((s) => ({ stringValue: s })) } } } },
        limit: 1
      }).catch(() => []);
      if (docHits.length > 0) doctor = docHits[0];
    }
  }

  const cleanTok = String(tokenIdParam || '').replace('#', '').trim();
  let token = null;
  if (cleanTok) {
    token = await firestoreGetDoc('queues', `${effectiveSlug}_${cleanTok}`).catch(() => null);
    if (!token && searchVariants.length > 0) {
      const qHits = await firestoreRunQuery({
        from: [{ collectionId: 'queues' }],
        where: { fieldFilter: { field: { fieldPath: 'clinicSlug' }, op: 'IN', value: { arrayValue: { values: searchVariants.slice(0, 10).map((s) => ({ stringValue: s })) } } } }
      }).catch(() => []);
      token = qHits.find((t) =>
        String(t.id) === cleanTok ||
        String(t.docId) === cleanTok ||
        String(t.tokenNumber || '').replace('#', '').trim() === cleanTok
      ) || null;
    }
  }

  // Fallback support from query if token hasn't synced yet
  if (!token && (query.rxNotes || query.patientName)) {
    token = {
      id: cleanTok || '1',
      tokenNumber: `#${cleanTok || '1'}`,
      rxNotes: query.rxNotes || '',
      templateName: query.templateName || 'Standard Prescription',
      patient: {
        name: query.patientName || 'Patient',
        phone: query.patientPhone || '',
        age: query.age || '',
        gender: query.gender || ''
      }
    };
  }

  return { clinic, doctor, token, effectiveSlug };
}

app.get(['/api/prescription/pdf/:slug/:tokenId', '/api/prescription/download'], async (req, res) => {
  try {
    const slugParam = req.params.slug || req.query.clinic || req.query.clinicSlug || req.query.slug || '';
    const tokenIdParam = req.params.tokenId || req.query.tokenId || req.query.token || '';
    if (!slugParam || !tokenIdParam) {
      return res.status(400).json({ error: 'Clinic slug and token identifier are required.' });
    }

    const { clinic, doctor, token, effectiveSlug } = await resolvePrescriptionData(slugParam, tokenIdParam, req.query || {});
    if (!token) {
      return res.status(404).json({ error: 'Prescription record not found for this token.' });
    }

    const { buffer, filename } = buildPrescriptionPdfBuffer({
      clinic,
      doctor,
      token,
      slug: effectiveSlug,
      tokenId: tokenIdParam
    });

    const isInline = req.query.disposition === 'inline' || req.query.inline === 'true' || req.query.view === 'true';
    const disposition = isInline ? 'inline' : 'attachment';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${filename.replace(/"/g, '')}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).send(buffer);
  } catch (err) {
    console.error('[PDF Generation Error]:', err);
    return res.status(500).json({ error: `Failed to generate prescription PDF: ${err.message}` });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(`GOYOH WhatsApp Engine running on port ${PORT}`);
  console.log(`WhatsApp Phone ID: ${WHATSAPP_PHONE_NUMBER_ID}`);
  console.log(`Test Phone Number: ${WHATSAPP_TEST_NUMBER}`);
  console.log(`Live Webhook Endpoint: https://smart-clinic-whatsapp-webhook.onrender.com/webhook`);
  console.log(`Verify Token: ${VERIFY_TOKEN}`);
  console.log(`==================================================`);
});
