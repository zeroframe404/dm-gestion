// La identidad del navegador (User-Agent) de la ventana de ingreso a Facebook y a TikTok.
//
// Electron la arma con el nombre del programa: «… DM Gestión/18.1.8 Chrome/… Electron/…». La «ó» no es
// ASCII, y Facebook rechaza cualquier pedido con un User-Agent así: contesta una página en blanco que
// dice «4xx Client Error — The request could not be processed», antes de mostrar siquiera el ingreso.
// Con «DM Gestion» (sin tilde) contesta normal. Por eso la ventana de ingreso va con la tilde sacada.
//
// Va aparte de `oauth.ts` porque éste importa `electron` y así se puede probar con el runner de Node.

/** El mismo User-Agent con las tildes sacadas y sin ningún carácter fuera de ASCII imprimible. */
export function agenteDeUsuarioSoloAscii(agente: string): string {
  return agente
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim()
}
