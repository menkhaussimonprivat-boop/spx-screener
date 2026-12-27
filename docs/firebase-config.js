/* Zugang zum Firebase-Projekt für die Anmeldung mit Google. Solange hier null steht, gibt es keinen Knopf „Anmelden“
   und das Dashboard speichert nur im Browser. Die Werte zeigt die Firebase-Konsole unter Projekteinstellungen → Meine Apps → Web-App.
   Sie sind kein Geheimnis: Jeder Browser bekommt sie zu sehen. Den Zugriff regeln allein die Regeln in firestore.rules.

   So sieht es ausgefüllt aus:
   window.SCREENER_FIREBASE = {
     apiKey: 'AIza…',
     authDomain: 'mein-projekt.firebaseapp.com',
     projectId: 'mein-projekt',
     appId: '1:123:web:abc',
     datenschutz: ''            // Adresse der Datenschutzerklärung; ist sie gesetzt, steht der Link im Anmeldefenster
   }; */
window.SCREENER_FIREBASE = null;
