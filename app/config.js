// Zugangsdaten aus dem Supabase-Dashboard (Project Settings -> API).
// Solange diese Felder leer sind, läuft die App im Demo-Modus (Beispieldaten, nur auf diesem Gerät).
window.TCI_CONFIG = {
  SUPABASE_URL: 'https://syrvjqcovapokaslhubo.supabase.co',        // z. B. 'https://abcd1234.supabase.co'
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN5cnZqcWNvdmFwb2thc2xodWJvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc0NTEyMjIsImV4cCI6MjExMzAyNzIyMn0.3mti0FdfOE9j9uXOrmmXjUFe76IXUSslhdeS7Dc9K8o',   // "anon public" Schlüssel (darf öffentlich sein)
  VAPID_PUBLIC_KEY: 'BIKxO4WCj71P_dY32g4i6WzrKnhfW-x4KUMTroD_DU6aoLY6IEAkIA8FSVanONzlaOhHApTfCsbE8fUHr07MbaA',      // öffentlicher Push-Schlüssel (von send-push automatisch erzeugt)
  // Verantwortlich für den Datenschutz (Seite „Datenschutz“ in der App, öffentlich sichtbar)
  PRIVACY: { name: 'Christian Stockinger', address: 'Rat-Klingmann-Weg 1, 67246 Dirmstein', email: 'c.d.stockinger@googlemail.com' },
  LINEUP_SIZE: { h30: 4, h40: 4 },   // 4er-Mannschaften im Sommer 2027
};
