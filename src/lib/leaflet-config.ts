import type * as Leaflet from "leaflet";

/** Caminhos explícitos evitam o autodetect de imagens do Leaflet em bundles Next. */
export function configurarLeaflet(mod: typeof Leaflet) {
  mod.Icon.Default.imagePath = "";
  mod.Icon.Default.mergeOptions({
    iconUrl: "/mapa/marker-icon.png",
    iconRetinaUrl: "/mapa/marker-icon-2x.png",
    shadowUrl: "/mapa/marker-shadow.png",
  });
}
