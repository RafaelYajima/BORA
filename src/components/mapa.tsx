"use client";

import { useEffect, useRef, useState, useId } from "react";
import { Crosshair, MapPin, X } from "lucide-react";
import type L from "leaflet";
import { configurarLeaflet } from "@/lib/leaflet-config";
import { textoPopup } from "@/lib/mapa-texto";

type Coordenada = { latitude: number | null; longitude: number | null };

export function MapaPicker({
  latitude,
  longitude,
  onChange,
}: Coordenada & { onChange: (lat: number | null, lng: number | null) => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const marcador = useRef<L.Marker | null>(null);
  const leafletMod = useRef<typeof L | null>(null);
  const aoMudar = useRef(onChange);
  const alvo = useRef<Coordenada>({ latitude, longitude });

  useEffect(() => { aoMudar.current = onChange; }, [onChange]);
  const [posicao, setPosicao] = useState<Coordenada>({ latitude, longitude });
  const [erroLocalizacao, setErroLocalizacao] = useState("");

  useEffect(() => {
    let ativo = true;
    let leaflet: typeof L;

    import("leaflet").then((mod) => {
      if (!ativo || !holder.current || mapa.current) return;
      configurarLeaflet(mod);
      leaflet = mod;
      leafletMod.current = mod;
      const destino = alvo.current;
      const centro: [number, number] = destino.latitude != null && destino.longitude != null
        ? [destino.latitude, destino.longitude]
        : [-21.212, -50.44];
      const map = leaflet.map(holder.current, { center: centro, zoom: destino.latitude != null ? 15 : 12 });
      leaflet.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const marker = destino.latitude != null && destino.longitude != null ? leaflet.marker(centro, { draggable: true }).addTo(map) : null;
      marker?.on("dragend", () => {
        const p = marker.getLatLng();
        setPosicao({ latitude: p.lat, longitude: p.lng });
        aoMudar.current(p.lat, p.lng);
      });
      map.on("click", (ev: L.LeafletMouseEvent) => {
        if (marcador.current) {
          marcador.current.setLatLng(ev.latlng);
        } else {
          marcador.current = leaflet.marker(ev.latlng, { draggable: true }).addTo(map);
          marcador.current.on("dragend", () => {
            const p = marcador.current!.getLatLng();
            setPosicao({ latitude: p.lat, longitude: p.lng });
            aoMudar.current(p.lat, p.lng);
          });
        }
        setPosicao({ latitude: ev.latlng.lat, longitude: ev.latlng.lng });
        aoMudar.current(ev.latlng.lat, ev.latlng.lng);
      });
      mapa.current = map;
      marcador.current = marker;
      setTimeout(() => map.invalidateSize(), 100);
    });

    return () => {
      ativo = false;
      mapa.current?.remove();
      mapa.current = null;
    };
    // A posição inicial é definida só na montagem; mudanças posteriores são
    // tratadas pelo efeito abaixo, que usa a ref `alvo`.
  }, []);

  // Quando o endereço é escolhido na busca, o mapa precisa acompanhar.
  useEffect(() => {
    alvo.current = { latitude, longitude };
    if (latitude == null || longitude == null) {
      marcador.current?.remove();
      marcador.current = null;
      return;
    }
    const map = mapa.current;
    const mod = leafletMod.current;
    if (!map || !mod) return;
    const pos = mod.latLng(latitude, longitude);
    if (marcador.current) {
      marcador.current.setLatLng(pos);
    } else {
      marcador.current = mod.marker(pos, { draggable: true }).addTo(map);
      marcador.current.on("dragend", () => {
        const p = marcador.current!.getLatLng();
        setPosicao({ latitude: p.lat, longitude: p.lng });
        aoMudar.current(p.lat, p.lng);
      });
    }
    setPosicao({ latitude, longitude });
    map.flyTo(pos, Math.max(map.getZoom(), 15));
  }, [latitude, longitude]);

  function usarMinhaLocalizacao() {
    setErroLocalizacao("");
    if (!navigator.geolocation) {
      setErroLocalizacao("Este navegador não oferece localização automática. Digite o endereço acima.");
      return;
    }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const lat = coords.latitude;
      const lng = coords.longitude;
      setPosicao({ latitude: lat, longitude: lng });
      aoMudar.current(lat, lng);
      mapa.current?.flyTo([lat, lng], 16);
      if (marcador.current) marcador.current.setLatLng([lat, lng]);
      else if (mapa.current && leafletMod.current) {
        marcador.current = leafletMod.current.marker([lat, lng], { draggable: true }).addTo(mapa.current);
        marcador.current.on("dragend", () => {
          const p = marcador.current!.getLatLng();
          setPosicao({ latitude: p.lat, longitude: p.lng });
          aoMudar.current(p.lat, p.lng);
        });
      }
    }, (falha) => {
      setErroLocalizacao(
        falha.code === 1
          ? "Permissão de localização negada. Digite o endereço ou clique no mapa."
          : "Não conseguimos obter sua localização. Tente novamente ou escolha no mapa."
      );
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }

  return (
    <div className="space-y-2">
      <div ref={holder} className="h-56 w-full overflow-hidden rounded-xl border border-line" />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-muted">
          {posicao.latitude != null && posicao.longitude != null
            ? <><MapPin size={13} className="mr-1 inline" />{posicao.latitude.toFixed(5)}, {posicao.longitude.toFixed(5)}</>
            : "Clique no mapa para marcar o ponto do evento"}
        </span>
        <button type="button" onClick={usarMinhaLocalizacao} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
          <Crosshair size={14} /> Usar minha localização
        </button>
      </div>
      {(posicao.latitude != null || posicao.longitude != null) && (
        <button type="button" onClick={() => { setPosicao({ latitude: null, longitude: null }); aoMudar.current(null, null); marcador.current?.remove(); marcador.current = null; }} className="text-xs font-medium text-danger hover:underline">
          Remover ponto do mapa
        </button>
      )}
      {erroLocalizacao && <p className="text-xs font-medium text-danger">{erroLocalizacao}</p>}
    </div>
  );
}

export function MapaModal({
  titulo,
  latitude,
  longitude,
  onFechar,
}: {
  titulo: string;
  latitude: number;
  longitude: number;
  onFechar: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const holder = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);

  useEffect(() => {
    const elemento = dialogo.current;
    const anterior = document.activeElement;
    elemento?.showModal();
    return () => {
      elemento?.close();
      if (anterior instanceof HTMLElement) anterior.focus();
    };
  }, []);

  useEffect(() => {
    let ativo = true;
    import("leaflet").then((L) => {
      if (!ativo || !holder.current) return;
      configurarLeaflet(L);
      const map = L.map(holder.current, { center: [latitude, longitude], zoom: 15 });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      L.marker([latitude, longitude]).addTo(map).bindPopup(textoPopup(titulo)).openPopup();
      mapa.current = map;
      setTimeout(() => map.invalidateSize(), 100);
    });
    return () => {
      ativo = false;
      mapa.current?.remove();
      mapa.current = null;
    };
  }, [latitude, longitude, titulo]);

  return (
    <dialog ref={dialogo} aria-labelledby={tituloId}
      className="fixed inset-0 m-auto w-full max-w-2xl border-0 bg-transparent p-4 backdrop:bg-black/60"
      onCancel={(e) => { e.preventDefault(); onFechar(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <div className="card w-full max-w-2xl overflow-hidden p-0" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h3 id={tituloId} className="font-display font-bold text-ink">📍 {titulo}</h3>
          <button onClick={onFechar} aria-label="Fechar mapa" className="rounded-lg p-1.5 text-muted hover:bg-soft hover:text-ink"><X size={19} /></button>
        </div>
        <div ref={holder} className="h-[60vh] w-full" />
      </div>
    </dialog>
  );
}
