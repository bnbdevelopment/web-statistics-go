"use client";
import React, { useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";

export interface LocationData {
  City: string;
  Latitude: number;
  Longitude: number;
  UserCount: number;
}

const MapContent = dynamic(
  async () => {
    const { MapContainer, TileLayer, useMap } = await import("react-leaflet");
    const L = (await import("leaflet")) as typeof Leaflet;
    if (typeof window !== "undefined") {
      if (!L.heatLayer) {
        await import("leaflet.heat");
      }
    }

    const HeatmapLayer = ({
      points,
    }: {
      points: [number, number, number][];
    }) => {
      const map = useMap();

      useEffect(() => {
        if (!points.length) return;

        const L = (window as Window & { L?: typeof Leaflet }).L;
        if (!L || !L.heatLayer) {
          console.error("L.heatLayer is not available");
          return;
        }

        const layer = L.heatLayer(points, {
          radius: 40,
          blur: 25,
          maxZoom: 17,
          max: 1.0,
          minOpacity: 0.5,
          gradient: {
            0.0: "blue",
            0.3: "cyan",
            0.5: "lime",
            0.7: "yellow",
            0.9: "orange",
            1.0: "red",
          },
        }).addTo(map);

        return () => {
          map.removeLayer(layer);
        };
      }, [map, points]);

      return null;
    };

    const ClientMap = ({ locations }: { locations: LocationData[] }) => {
      const heatmapPoints = useMemo(() => {
        if (!locations.length) return [];
        const maxSessions = Math.max(...locations.map((l) => l.UserCount), 1);

        return locations.map((l) => {
          const normalizedIntensity =
            Math.log(l.UserCount + 1) / Math.log(maxSessions + 1);
          const boostedIntensity = Math.min(normalizedIntensity * 1.5, 1);

          return [l.Latitude, l.Longitude, boostedIntensity] as [
            number,
            number,
            number,
          ];
        });
      }, [locations]);

      return (
        <MapContainer
          center={[47.1625, 19.5033]}
          zoom={7}
          style={{ height: "clamp(300px, 50vh, 460px)", width: "100%", minHeight: 300 }}
        >
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <HeatmapLayer points={heatmapPoints} />
        </MapContainer>
      );
    };

    return ClientMap;
  },
  {
    ssr: false,
    loading: () => (
      <div
        style={{
          height: "clamp(300px, 50vh, 460px)",
          width: "100%",
          minHeight: 300,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <p>Térkép betöltése…</p>
      </div>
    ),
  },
);

const MapComponent = ({ locations }: { locations: LocationData[] }) => {
  return (
    <div style={{ height: "clamp(300px, 50vh, 460px)", width: "100%", minHeight: 300, minWidth: 0 }}>
      <MapContent locations={locations} />
    </div>
  );
};

export default MapComponent;
