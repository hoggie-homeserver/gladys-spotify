# Spotify

Cette integration connecte votre compte Spotify a Gladys et expose les appareils
Spotify Connect comme lecteurs musicaux.

## Configuration

1. Ouvrez le [tableau de bord Spotify Developer](https://developer.spotify.com/dashboard).
2. Creez une application (ou ouvrez-en une existante).
3. Dans les parametres de l'application, ajoutez exactement cette URI de
   redirection :

   `https://my.gladysassistant.com/redirect/oauth`

4. Copiez le **Client ID** et le **Client secret**.
5. Dans Gladys, ouvrez **Integrations -> Spotify -> Configuration**.
6. Collez le Client ID et le Client secret, puis cliquez sur **Connecter**.
7. Autorisez l'application dans Spotify.
8. Ouvrez Spotify sur un telephone/ordinateur/enceinte, puis utilisez l'onglet
   **Decouverte** dans Gladys pour ajouter les appareils Spotify Connect
   disponibles.

## Notes

- Le controle de lecture necessite un compte Spotify Premium.
- Les appareils Spotify apparaissent uniquement lorsqu'ils sont visibles par
  Spotify Connect.
- La file d'attente peut etre affichee, mais sauter vers un element de la file
  n'est pas pris en charge par l'API Web Spotify.
