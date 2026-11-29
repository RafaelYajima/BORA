/** Leaflet interpreta strings como HTML: títulos de usuários devem virar nós de texto. */
export function textoPopup(texto: string, doc: Document = document) {
  const elemento = doc.createElement("span");
  elemento.textContent = texto;
  return elemento;
}
