"use client";
import React, { useState, useMemo } from "react";
import ReactFlow, {
  Controls,
  useNodesState,
  useEdgesState,
  MarkerType,
  Position,
  Edge,
  Node,
  NodeProps,
  Handle,
} from "reactflow";
import "reactflow/dist/style.css";
import dagre from "dagre";
import { Alert, Empty, Select } from "antd";
import { SwapOutlined } from "@ant-design/icons";
import { formatInt } from "@/utils/format";
import { LoadState, useApi } from "../useApi";

interface ApiNode {
  name: string;
}

interface ApiLink {
  source: number;
  target: number;
  value: number;
}

interface ApiData {
  nodes: ApiNode[];
  links: ApiLink[];
}

const AnalyticsNode = ({ data }: NodeProps) => {
  return (
    <div
      style={{
        padding: "8px 12px",
        background: "#ffffff",
        border: `1px solid ${data.isStart ? "#0f4c81" : "#e2e0d8"}`,
        borderRadius: 6,
        minWidth: 160,
        fontSize: 12,
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ visibility: "hidden" }}
      />

      <div style={{ fontWeight: 700, color: "#18202c", marginBottom: 4 }}>
        {data.isStart ? `Kiinduló oldal · ${data.label}` : data.label}
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          color: "#4d5a6b",
        }}
      >
        <SwapOutlined aria-hidden="true" />
        <span>{formatInt(data.transitions)} átlépés</span>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        style={{ visibility: "hidden" }}
      />
    </div>
  );
};

const getLayoutedElements = (nodes: Node[], edges: Edge[]) => {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));

  const nodeWidth = 180;
  const nodeHeight = 60;

  dagreGraph.setGraph({
    rankdir: "LR",
    ranksep: 120,
    nodesep: 40,
  });

  nodes.forEach((node) => {
    dagreGraph.setNode(node.id, { width: nodeWidth, height: nodeHeight });
  });

  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);
  });

  dagre.layout(dagreGraph);

  nodes.forEach((node) => {
    const nodeWithPosition = dagreGraph.node(node.id);
    node.targetPosition = Position.Left;
    node.sourcePosition = Position.Right;
    node.position = {
      x: nodeWithPosition.x - nodeWidth / 2,
      y: nodeWithPosition.y - nodeHeight / 2,
    };
  });

  return { nodes, edges };
};

function buildGraph(data: ApiData) {
  if (!data?.nodes?.length || !data?.links?.length) return { nodes: [], edges: [] };
  const allValues = data.links.map((l) => l.value);
  const maxVal = Math.max(...allValues);
  const avgVal = allValues.reduce((a, b) => a + b, 0) / allValues.length;

  const THRESHOLD = Math.max(3, avgVal * 0.4);

  const relevantLinks = data.links.filter((link) => link.value >= THRESHOLD);

  const activeNodeIndices = new Set<number>();
  relevantLinks.forEach((l) => {
    activeNodeIndices.add(l.source);
    activeNodeIndices.add(l.target);
  });

  const nodeVisits: Record<string, number> = {};
  relevantLinks.forEach((l) => {
    nodeVisits[l.target] = (nodeVisits[l.target] || 0) + l.value;
    if (nodeVisits[l.source] === undefined) nodeVisits[l.source] = 0;
  });

  const flowNodes: Node[] = [];
  data.nodes.forEach((node, index) => {
    if (activeNodeIndices.has(index)) {
      const isStart = index === 0 || node.name === "/";
      const displayVisits = isStart
        ? relevantLinks
            .filter((l) => l.source === index)
            .reduce((sum, l) => sum + l.value, 0)
        : nodeVisits[index] || 0;

      flowNodes.push({
        id: index.toString(),
        type: "analyticsNode",
        data: {
          label: node.name,
          transitions: displayVisits,
          isStart,
        },
        position: { x: 0, y: 0 },
      });
    }
  });

  const flowEdges: Edge[] = relevantLinks.map((link) => {
    const ratio = link.value / maxVal;
    const width = Math.max(2, ratio * 8);

    return {
      id: `e${link.source}-${link.target}`,
      source: link.source.toString(),
      target: link.target.toString(),
      type: "default",
      animated: false,
      label: link.value.toString(),
      labelStyle: { fill: "#0f4c81", fontWeight: 700 },
      labelBgStyle: { fill: "#ffffff", fillOpacity: 0.9 },
      style: {
        stroke: "#0f4c81",
        strokeWidth: width,
        opacity: 0.85,
      },
      markerEnd: { type: MarkerType.ArrowClosed, color: "#0f4c81" },
    };
  });

  return getLayoutedElements(flowNodes, flowEdges);
};

const nodeTypes = { analyticsNode: AnalyticsNode };

function JourneyGraph({ data }: { data: ApiData }) {
  const layout = useMemo(() => buildGraph(data), [data]);
  const [nodes, , onNodesChange] = useNodesState(layout.nodes);
  const [edges, , onEdgesChange] = useEdgesState(layout.edges);
  if (!nodes.length) return <Empty description="Nincs elég adat a fő útvonalak kirajzolásához." />;

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      fitView
      attributionPosition="bottom-right"
    >
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

const AverageJourney = ({ query }: { query: string }) => {
  const [startPageFilter, setStartPageFilter] = useState("");
  const [endPageFilter, setEndPageFilter] = useState("");
  const pages = useApi<{ pages: string[] | null }>(`statistics/unique-pages?${query}`);
  const uniquePages = pages.data?.pages ?? [];
  const params = new URLSearchParams(query);
  if (startPageFilter) params.set("start_page", startPageFilter);
  if (endPageFilter) params.set("end_page", endPageFilter);
  const journey = useApi<ApiData>(`average-journey?${params}`, "POST");

  return (
    <div
      style={{
        width: "100%",
        minHeight: 540,
        background: "#f6f5f1",
        borderRadius: 8,
        border: "1px solid #e2e0d8",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          padding: 16,
          display: "flex",
          gap: 16,
          flexWrap: "wrap",
          backgroundColor: "#ffffff",
          borderBottom: "1px solid #e2e0d8",
          borderRadius: "8px 8px 0 0",
          flexShrink: 0,
        }}
      >
        <div style={{ flex: "1 1 200px", maxWidth: 260 }}>
          <label htmlFor="journey-start" className="control-label">
            Kiinduló oldal
          </label>
          <Select
            id="journey-start"
            showSearch
            allowClear
            placeholder="Kiinduló oldal szűrése"
            optionFilterProp="label"
            onChange={(value) => setStartPageFilter(value || "")}
            value={startPageFilter || undefined}
            style={{ width: "100%" }}
            options={uniquePages.map((page) => ({ value: page, label: page }))}
          />
        </div>
        <div style={{ flex: "1 1 200px", maxWidth: 260 }}>
          <label htmlFor="journey-end" className="control-label">
            Céloldal
          </label>
          <Select
            id="journey-end"
            showSearch
            allowClear
            placeholder="Céloldal szűrése"
            optionFilterProp="label"
            onChange={(value) => setEndPageFilter(value || "")}
            value={endPageFilter || undefined}
            style={{ width: "100%" }}
            options={uniquePages.map((page) => ({ value: page, label: page }))}
          />
        </div>
      </div>
      {pages.status === "error" && <Alert type="error" message="Hiba: Az oldalak listája nem tölthető be." showIcon />}
      <div style={{ height: 480, position: "relative" }}>
        {journey.status === "ready"
          ? <JourneyGraph key={params.toString()} data={journey.data} />
          : <LoadState status={journey.status} />}
      </div>
    </div>
  );
};

export default AverageJourney;
