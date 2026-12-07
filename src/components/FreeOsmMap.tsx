import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { GeoPoint } from '../utils/geo';

export interface MapMarkerItem {
  id: string;
  label: string;
  sublabel?: string;
  lat: number;
  lng: number;
}

interface FreeOsmMapProps {
  center: GeoPoint;
  selectedPoint?: GeoPoint | null;
  markers?: MapMarkerItem[];
  onPickPoint?: (pt: GeoPoint) => void;
  heightClass?: string;
}

export const FreeOsmMap: React.FC<FreeOsmMapProps> = ({
  center,
  selectedPoint,
  markers = [],
  onPickPoint,
  heightClass = 'h-56',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pickMarkerRef = useRef<L.Marker | null>(null);
  const extraLayerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 13,
      scrollWheelZoom: false,
      attributionControl: true,
    });

    // 100% Free OpenStreetMap tiles (zero paid Maps API key required)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 18,
    }).addTo(map);

    extraLayerRef.current = L.layerGroup().addTo(map);

    if (onPickPoint) {
      map.on('click', (e: L.LeafletMouseEvent) => {
        onPickPoint({
          lat: Number(e.latlng.lat.toFixed(5)),
          lng: Number(e.latlng.lng.toFixed(5)),
        });
      });
    }

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      pickMarkerRef.current = null;
      extraLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const target = selectedPoint || center;
    map.setView([target.lat, target.lng], map.getZoom(), { animate: true });

    const pinIcon = L.divIcon({
      className: 'dafaibazaar-osm-pin',
      html: `<div style="width:26px;height:26px;border-radius:9999px;background:#047857;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.35);"></div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    });

    if (selectedPoint) {
      if (!pickMarkerRef.current) {
        pickMarkerRef.current = L.marker([selectedPoint.lat, selectedPoint.lng], { icon: pinIcon }).addTo(map);
      } else {
        pickMarkerRef.current.setLatLng([selectedPoint.lat, selectedPoint.lng]);
      }
    }
  }, [center.lat, center.lng, selectedPoint?.lat, selectedPoint?.lng]);

  useEffect(() => {
    const layer = extraLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const shopIcon = L.divIcon({
      className: 'dafaibazaar-shop-pin',
      html: `<div style="width:18px;height:18px;border-radius:9999px;background:#ea580c;border:2px solid #ffffff;box-shadow:0 1px 6px rgba(15,23,42,0.35);"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });

    markers.forEach((m) => {
      const mk = L.marker([m.lat, m.lng], { icon: shopIcon });
      const tipText = m.sublabel ? `${m.label} · ${m.sublabel}` : m.label;
      const tipNode = document.createElement('span');
      tipNode.textContent = tipText;
      mk.bindTooltip(tipNode, {
        direction: 'top',
      });
      mk.addTo(layer);
    });
  }, [markers]);

  return (
    <div
      ref={containerRef}
      className={`w-full ${heightClass} rounded-xl overflow-hidden border border-slate-200 bg-slate-100 z-0`}
    />
  );
};
