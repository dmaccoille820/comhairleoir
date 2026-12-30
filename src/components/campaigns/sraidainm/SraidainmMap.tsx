"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";




export interface PublicStreet {
  id: string;
  nameEn: string;
  nameGa: string | null;
  etymologyNote: string | null;
  translationStatus: string | null;
  irishFormStatus: string | null;
  irishFormSource: string | null;
  deaWards: string;
  councilArea: string;
  postcodePrefix: string | null;
  latitude: number;
  longitude: number;
  registeredVoters: number;
  rawSupportCount: number;
  verifiedCount: number;
  requiredSignatures: number;
  hasRegisterData: boolean;
  thresholdReachedAt: string | null;
  githubIssueNumber: number | null;
  githubIssueUrl: string | null;
}


interface SraidainmMapProps {
  streets: PublicStreet[];
  threshold: number;
  selectedStreetId: string | null;
  draftPin: { lat: number; lng: number } | null;
  onSelectStreet: (street: PublicStreet) => void;
  onPickCoordinates: (lat: number, lng: number) => void;
}

// Default center: Belfast, Northern Ireland
const DEFAULT_CENTER: [number, number] = [54.65, -6.18];
const DEFAULT_ZOOM = 11;

export default function SraidainmMap({
  streets,
  threshold,
  selectedStreetId,
  draftPin,
  onSelectStreet,
  onPickCoordinates,
}: SraidainmMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  // Initialize Leaflet map once on mount
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);

    map.on("click", (event: L.LeafletMouseEvent) => {
      onPickCoordinates(
        Number(event.latlng.lat.toFixed(6)),
        Number(event.latlng.lng.toFixed(6))
      );
    });

    mapRef.current = map;
    layerGroupRef.current = layerGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-render street circle markers and draft pin when state changes
  useEffect(() => {
    const layerGroup = layerGroupRef.current;
    if (!layerGroup) return;

    layerGroup.clearLayers();

    for (const street of streets) {
      const isSelected = street.id === selectedStreetId;
      const target = street.requiredSignatures;
      const reached = street.verifiedCount >= target;
      const halfway = street.verifiedCount >= Math.ceil(target / 2);

      const color = reached ? "#059669" : halfway ? "#d97706" : "#2563eb";

      const marker = L.circleMarker([street.latitude, street.longitude], {
        radius: isSelected ? 12 : 9,
        color: isSelected ? "#0f172a" : color,
        weight: isSelected ? 3 : 2,
        fillColor: color,
        fillOpacity: 0.8,
      });

      const candidate =
        street.irishFormStatus === "candidate" ||
        street.irishFormStatus === "AI_SUGGESTED" ||
        !street.irishFormStatus;
      const title = street.nameGa
        ? `${street.nameEn} / ${street.nameGa}${candidate ? " (iarrthóir)" : ""}`
        : street.nameEn;

      marker.bindTooltip(
        `<strong>${title}</strong><br/>${street.deaWards} - ${street.verifiedCount}/${target} tacaíocht`,
        { direction: "top" }
      );

      marker.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectStreet(street);
      });

      marker.addTo(layerGroup);
    }

    if (draftPin) {
      const draftMarker = L.circleMarker([draftPin.lat, draftPin.lng], {
        radius: 10,
        color: "#7c3aed",
        weight: 3,
        dashArray: "4 3",
        fillColor: "#a855f7",
        fillOpacity: 0.55,
      });

      draftMarker.bindTooltip("Sráid nua roghnaithe agat", { direction: "top" });
      draftMarker.addTo(layerGroup);
    }
  }, [streets, threshold, selectedStreetId, draftPin, onSelectStreet]);

  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-sm">
      <div ref={containerRef} className="h-[440px] w-full z-0" />
      <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
          Ag bailiú tacaíochta
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-600" />
          Leath bealaigh ann
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
          Tairseach sroichte
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-purple-600" />
          Biorán nua (cliceáil ar an léarscáil)
        </span>
      </div>
    </div>
  );
}
