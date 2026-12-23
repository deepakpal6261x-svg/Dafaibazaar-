import admin from "firebase-admin";

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n"),
    }),
  });
}

const db = admin.firestore();

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  if (req.headers["x-notify-secret"] !== process.env.NOTIFY_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const { orderId, role = "employee", title, body } = req.body || {};

  try {
    const snap = await db
      .collection("fcmTokens")
      .where("enabled", "==", true)
      .where("role", "==", role)
      .get();

    const tokenMap = new Map();
    snap.forEach((doc) => {
      const data = doc.data();
      if (data.token) {
        tokenMap.set(data.token, doc.ref);
      }
    });

    const tokens = Array.from(tokenMap.keys());
    if (!tokens.length) {
      return res.status(200).json({ sent: 0, message: "No active tokens" });
    }

    const response = await admin.messaging().sendEachForMulticast({
      tokens,
      notification: {
        title: title || "नया ऑर्डर आया",
        body: body || `Order #${orderId} received on DafaiBazaar`,
      },
      webpush: {
        fcmOptions: {
          link: "https://dafaibazaarhai.vercel.app/",
        },
      },
    });

    const cleanup = [];
    response.responses.forEach((r, idx) => {
      if (!r.success) {
        const code = r.error?.code || "";
        if (
          code === "messaging/registration-token-not-registered" ||
          code === "messaging/invalid-registration-token"
        ) {
          cleanup.push(tokenMap.get(tokens[idx]).update({ enabled: false }));
        }
      }
    });
    await Promise.all(cleanup);

    return res.status(200).json({
      successCount: response.successCount,
      failureCount: response.failureCount,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Push failed" });
  }
}
