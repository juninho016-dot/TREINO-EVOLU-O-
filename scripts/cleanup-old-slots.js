const { initializeApp, cert } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");

const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);

const app = initializeApp({
  credential: cert(serviceAccount),
  databaseURL: "https://lc-unhas-e-beleza-default-rtdb.firebaseio.com",
});

async function main() {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const ref = getDatabase(app).ref("publicSlots");
  const snapshot = await ref.get();

  if (!snapshot.exists()) {
    console.log("Nenhum horário público para limpar.");
    return;
  }

  const updates = {};
  snapshot.forEach((dateSnapshot) => {
    if (dateSnapshot.key < today) updates[dateSnapshot.key] = null;
  });

  if (Object.keys(updates).length) {
    await ref.update(updates);
  }

  console.log(`Limpeza concluída. Data de referência: ${today}. Dias removidos: ${Object.keys(updates).length}.`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Falha na limpeza automática:", error);
    process.exit(1);
  });
