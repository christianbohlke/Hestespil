# Hestespil

App til at holde styr på indsatser, odds og udbetaling i et hestespil med seks heste. Siden ligger på GitHub Pages, og spillene ligger i Firebase (Cloud Firestore). Der er ingen server og intet, der skal bygges.

## Opsætning

### 1. Firebase
1. Opret et projekt på [console.firebase.google.com](https://console.firebase.google.com). Gratisplanen Spark er nok, og Google Analytics er ikke nødvendigt.
2. **Authentication**: Kom i gang, vælg **Google** som loginmetode, og slå den til.
3. **Authentication > Settings > Authorized domains**: Tilføj `christianbohlke.github.io`.
4. **Firestore Database**: Opret databasen i **production mode**, og vælg en placering i Europa. Placeringen kan ikke ændres senere.
5. **Firestore > Rules**: Erstat indholdet med [firestore.rules](firestore.rules), og tryk Publish.
6. **Project settings > Your apps**: Webappens `apiKey`, `authDomain`, `projectId` og `appId` står i [firebase-config.js](firebase-config.js). Skifter du projekt, skal de skiftes her.

Værdierne i `firebase-config.js` er ikke hemmelige og må gerne ligge på GitHub. Det er `firestore.rules`, der beskytter spillene.

### 2. Giv adgang
Opret dig selv som ejer én gang i Firestore:

- **Samling**: `members`
- **Document ID**: din Google-mail med små bogstaver
- **Felt** `role` (string): `owner`

Send linket til resten. De logger ind og trykker **Anmod om adgang**, og du godkender dem i appen under **Spillere**. Du kan også invitere på forhånd under **Spillere > Adgang**, hvor du kan indsætte mange mails på én gang og vælge, om de kan se eller taste. Appen sender ingen mails. En ejer kan kun tilføjes eller fjernes i Firebase Console.

### 3. GitHub Pages
**Settings > Pages**: Vælg *Deploy from a branch*, `main` og `/ (root)`. Siden kommer på `https://christianbohlke.github.io/Hestespil/`. På GitHubs gratisplan skal repoet være offentligt.

### 4. Tidligere spil
Har du en `.spil.json`-fil med gamle spil, kan du vælge den på forsiden, før det første spil er startet. **Læg aldrig filen på GitHub**, for den indeholder navne og indsatser. `.gitignore` springer den over.

Fanen **Oversigt** viser alle gennemførte spil, delt op efter kategori.

### 5. Backup
Under **Spillere > Backup** kan ejeren gemme alle spil i Google Drev med ét tryk eller hente dem som en fil og gendanne fra den samme sted. Knappen til Drev kræver, at [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) er slået til i Firebase-projektet. Appen får kun adgang til de filer, den selv laver. Den opretter mappen *Hestespil backup*, som man gerne må flytte og omdøbe. Et spil i filen bliver præcis, som det var, da backuppen blev taget. Spil, der ikke er med i filen, bliver ikke ændret. Listen over adgange er også med. Når du gendanner, vælger du selv, om de adgange, der mangler eller er ændret, skal gendannes. Ejerrollen sættes altid i Firebase. Filen indeholder alles mails, så del den ikke. Hent en ny backup efter hvert spil, og gem den uden for GitHub.

## Filer

| Fil | Indhold |
|---|---|
| `index.html` | Hele appen: visning, regler og udregning |
| `backend.js` | Login, adgang og database |
| `firebase-config.js` | Oplysninger om dit Firebase-projekt |
| `firestore.rules` | Hvem der må se og ændre hvad |
| `vendor/firebase.js` | Firebase SDK 13.5.1, bygget med `npm install && npm run vendor` |

Beløb gemmes i hele øre.
