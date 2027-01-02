"use client";

import { useEffect, useMemo } from "react";
import { DomUtil, latLngBounds, tooltip, type LeafletMouseEvent } from "leaflet";
import { MapContainer, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { formatInt } from "@/utils/format";
import { sessionHeat } from "@/utils/sessionHeat";
import styles from "./Map.module.css";

export interface LocationData {
  City: string;
  Latitude: number;
  Longitude: number;
  UserCount: number;
}

const colors = ["#6054ec", "#9044ff", "#da48bd", "#ff7355", "#ffcc52"];
const fitOptions = { padding: [40, 40] as [number, number], maxZoom: 8 };

function HeatLayer({ locations }: { locations: LocationData[] }) {
  const map = useMap();
  useEffect(() => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.className = "leaflet-zoom-hide";
    canvas.style.pointerEvents = "none";
    canvas.width = 256;
    const gradient = ctx.createLinearGradient(0, 0, 256, 0);
    colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 1);
    const palette = ctx.getImageData(0, 0, 256, 1).data;
    map.getPanes().overlayPane.appendChild(canvas);
    const label = document.createElement("span");
    const hint = tooltip({ direction: "top", offset: [0, -8] }).setContent(label);
    let points: { x: number; y: number; sessions: number; location: LocationData }[] = [];

    function showNearest(event: LeafletMouseEvent) {
      let nearest: LocationData | undefined;
      let distance = 22 ** 2;
      for (const point of points) {
        const d2 = (event.containerPoint.x - point.x) ** 2 + (event.containerPoint.y - point.y) ** 2;
        if (d2 < distance) {
          nearest = point.location;
          distance = d2;
        }
      }
      if (!nearest) {
        hint.remove();
        return;
      }
      label.textContent = `${nearest.City} · ${formatInt(nearest.UserCount)} munkamenet`;
      hint.setLatLng([nearest.Latitude, nearest.Longitude]).addTo(map);
    }

    const hideHint = () => hint.remove();

    function draw() {
      if (!ctx) return;
      const { x: width, y: height } = map.getSize();
      if (!width || !height) return;
      DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      canvas.width = width;
      canvas.height = height;
      points = locations.map(location => {
        const { x, y } = map.latLngToContainerPoint([location.Latitude, location.Longitude]);
        return { x, y, sessions: location.UserCount, location };
      });
      const { weights, peak } = sessionHeat(points, width, height, 36);
      if (!peak) return;
      const image = ctx.createImageData(width, height);
      // Compress the colour scale only after nearby session counts have been added.
      for (let i = 0; i < weights.length; i++) {
        if (!weights[i]) continue;
        const level = Math.sqrt(weights[i] / peak);
        const offset = Math.round(level * 255) * 4;
        image.data[i * 4] = palette[offset];
        image.data[i * 4 + 1] = palette[offset + 1];
        image.data[i * 4 + 2] = palette[offset + 2];
        image.data[i * 4 + 3] = 225 * Math.min(1, level * 2.6);
      }
      ctx.putImageData(image, 0, 0);
    }

    draw();
    const fit = () => map.fitBounds(locations.map(row => [row.Latitude, row.Longitude]), {
      ...fitOptions, animate: false,
    });
    const handlers = {
      resize: fit, moveend: draw, mousemove: showNearest, click: showNearest,
      mouseout: hideHint, movestart: hideHint,
    };
    map.on(handlers);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => {
      observer.disconnect();
      map.off(handlers);
      hint.remove();
      canvas.remove();
    };
  }, [map, locations]);
  return null;
}

export default function MapComponent({ locations }: { locations: LocationData[] }) {
  const bounds = useMemo(() => latLngBounds(locations.map(
    ({ Latitude, Longitude }) => [Latitude, Longitude] as [number, number],
  )), [locations]);
  const total = locations.reduce((sum, loc) => sum + loc.UserCount, 0);

  return (
    <figure className={styles.figure}>
      <MapContainer
        bounds={bounds}
        boundsOptions={fitOptions}
        scrollWheelZoom={false}
        zoomSnap={0.25}
        className={styles.map}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <HeatLayer locations={locations} />
      </MapContainer>
      <figcaption className={styles.legend}>
        <span><strong>{formatInt(total)}</strong> helyhez kötött munkamenet</span>
        <span title="A látható területen mért munkamenetsűrűség">
          Kevesebb <i style={{ background: `linear-gradient(90deg, ${colors.join(",")})` }} /> Több
        </span>
      </figcaption>
    </figure>
  );
}
