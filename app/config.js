// Zugangsdaten aus dem Supabase-Dashboard (Project Settings -> API).
// Solange diese Felder leer sind, läuft die App im Demo-Modus (Beispieldaten, nur auf diesem Gerät).
window.TCI_CONFIG = {
  SUPABASE_URL: '',          // z. B. 'https://abcd1234.supabase.co'
  SUPABASE_ANON_KEY: '',     // "anon public" Schlüssel (darf öffentlich sein)
  VAPID_PUBLIC_KEY: '',      // öffentlicher Push-Schlüssel (siehe README)
  LINEUP_SIZE: { h30: 4, h40: 4 },   // 4er-Mannschaften im Sommer 2027
};
