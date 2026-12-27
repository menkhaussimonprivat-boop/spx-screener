/* Zugang zum Firebase-Projekt für die Anmeldung mit Google. Steht hier null, gibt es keinen Knopf „Anmelden“ und das
   Dashboard speichert nur im Browser. Die Werte zeigt die Firebase-Konsole unter Projekteinstellungen → Meine Apps → Web-App.
   Sie sind kein Geheimnis: Jeder Browser bekommt sie zu sehen. Den Zugriff regeln allein die Regeln in firestore.rules.
   datenschutz: Adresse der Datenschutzerklärung; ist sie gesetzt, steht der Link im Anmeldefenster. */
window.SCREENER_FIREBASE = {
  apiKey: 'AIzaSyCT15hUaRgsX2yIkZ0tdpIkZx-o-8nS40o',
  authDomain: 'stock-screener-7373e.firebaseapp.com',
  projectId: 'stock-screener-7373e',
  appId: '1:982234771319:web:d67f6a679bca4e713dfb72',
  datenschutz: ''
};
