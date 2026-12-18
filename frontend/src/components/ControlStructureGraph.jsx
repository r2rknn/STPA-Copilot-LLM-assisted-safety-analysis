import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import ReactFlow, {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  getStraightPath,
  MiniMap,
  Handle,      
  Position,    
} from "reactflow";

import "reactflow/dist/style.css";
import ControlActionUcaPanel from "./ControlActionUcaPanel";
import { createSubsystemGroupNodes } from "./subsystemLayout";
import { graphNodeHeight, layoutControlStructure } from "./graphLayout";

const STPANode = ({ data }) => {
  const handles = [
    ...data.ports.top.map((port) => ({ ...port, position: Position.Top })),
    ...data.ports.bottom.map((port) => ({ ...port, position: Position.Bottom })),
  ];
  return (
    <div className="flex h-full w-full items-center justify-center text-center select-none">
      {handles.map((port) => (
        <Handle
          key={port.id}
          id={port.id}
          type={port.type}
          position={port.position}
          style={{ left: port.offset, width: 1, height: 1, opacity: 0, border: 0 }}
        />
      ))}
      <span className="px-3 font-medium leading-tight">{data.label}</span>
    </div>
  );
};

const SignalEdge = ({ id, sourceX, sourceY, targetX, targetY, markerEnd, style, data }) => {
  const [path] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  const labelY = Math.min(sourceY, targetY) + 22;
  const labelStyle = {
    position: "absolute",
    top: 0,
    left: 0,
    transform: `translate(${data.labelX}px, ${labelY}px) ${data.align === "right" ? "translate(-100%, 0)" : ""}`,
    pointerEvents: "all",
    color: data.color,
    fontSize: 12,
    lineHeight: "16px",
    textAlign: data.align,
    whiteSpace: "nowrap",
  };
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
      <EdgeLabelRenderer>
        <div style={labelStyle}>
          {data.actions?.map((action) => (
            <button
              key={action.id}
              type="button"
              className="block border-0 bg-transparent p-0 text-inherit"
              style={{ color: "inherit", cursor: "pointer", lineHeight: "16px" }}
              onClick={(event) => {
                event.stopPropagation();
                data.onSelectAction(action);
              }}
            >
              {action.name}
            </button>
          ))}
          {data.feedback?.map((label, index) => <div key={`${label}-${index}`}>{label}</div>)}
        </div>
      </EdgeLabelRenderer>
    </>
  );
};

const SubsystemNode = ({ data }) => (
  <div className="relative h-full w-full rounded-2xl border-2 border-dashed border-slate-500 bg-slate-200/50">
    <span className="absolute left-4 top-2 text-xs font-semibold text-slate-700">
      {data.label}
    </span>
  </div>
);

const NODE_TYPES = { stpa: STPANode, subsystem: SubsystemNode };
const EDGE_TYPES = { signal: SignalEdge };

export default function ControlStructureGraph({
  report,
  onGenerateUcas,
  generatingActionId = null,
  generationError = "",
}) {
  const [selectedNode, setSelectedNode] = useState(null);
  const flowInstance = useRef(null);
  const containerRef = useRef(null);
  const selectControlAction = useCallback((action) => {
    setSelectedNode({
      id: String(action.id),
      data: {
        label: action.name || action.control_action_name || "Control Action",
        nodeType: "control_action",
        item: action,
      },
    });
  }, []);

  const { baseNodes, baseEdges } = useMemo(() => {
    const controllers = report?.control_structure?.controllers || [];
    const processes = report?.control_structure?.controlled_processes || [];
    const controlActions = report?.control_structure?.control_actions || [];

    // Map Controllers
    const controllerNodes = controllers.map((node) => ({
      id: node.id,
      position: { x: 0, y: 0 },
      type: "stpa",
      data: {
        label:
          node.name ||
          node.controller_name ||
          "Controller",

        nodeType: "controller",
        item: node,
      },
      style: { width: 190 },
    }));

    // Map Processes
    const processNodes = processes.map((node) => ({
      id: node.id,
      position: { x: 0, y: 0 },
      type: "stpa",
      data: {
        label: 
        node.name || 
        node.process_name ||
        "Process",
        nodeType: "controlled_process",
        item: node,
      },
      style: { width: 190 },
    }));

    const rawNodes = [...controllerNodes, ...processNodes].map((node) => {
      const width = Math.max(110, Array.from(node.data.label).length * 6.6 + 32);
      return {
        ...node,
        data: { ...node.data, ports: { top: [], bottom: [] } },
        style: {
          width,
          height: graphNodeHeight(node.data.label, width, 12),
          boxSizing: "border-box",
          background: "transparent",
          border: "3px solid #16181c",
          borderRadius: 16,
          padding: 0,
          color: "#16181c",
          fontWeight: 500,
          fontSize: 12,
        },
      };
    });
    const nodeById = new Map(rawNodes.map((node) => [String(node.id), node]));
    const linksByPair = new Map();
    const ensureLink = (from, to) => {
      const sourceId = String(from);
      const targetId = String(to);
      if (!nodeById.has(sourceId) || !nodeById.has(targetId)) return null;
      const key = `${sourceId}\u0000${targetId}`;
      if (!linksByPair.has(key)) {
        linksByPair.set(key, { from: sourceId, to: targetId, actions: [], feedback: [] });
      }
      return linksByPair.get(key);
    };

    controlActions.forEach((action) => {
      const source = action.source_controller || action.source || action.controller_id;
      const target = action.target_id || action.target_controller_id || action.target_process_id || action.target_process || action.target;
      const link = ensureLink(source, target);
      if (link) link.actions.push({ ...action, name: action.name || action.control_action_name || "Control Action" });
    });

    const controllerIds = new Set(controllers.map((controller) => String(controller.id)));
    processes.forEach((process) => {
      const sourceControllerIds = Array.isArray(process.source_controller_id)
        ? process.source_controller_id
        : process.source_controller_id
          ? [process.source_controller_id]
          : [];

      sourceControllerIds
        .filter((controllerId) => controllerIds.has(String(controllerId)))
        .forEach((controllerId) => ensureLink(controllerId, process.id));
    });
    const feedback = report?.control_structure?.feedback || [];
    feedback.forEach((item) => {
      const source = item.source_id || item.source || item.source_process;
      const target = item.target_controller || item.target;
      const link = ensureLink(target, source);
      if (link) link.feedback.push(item.name || "feedback");
    });

    const links = [...linksByPair.values()];
    const layout = layoutControlStructure(rawNodes, links);
    const laidOutById = new Map(layout.nodes.map((node) => [String(node.id), node]));
    const rawEdges = [];
    layout.links.forEach((link, index) => {
      const actionSource = laidOutById.get(link.from);
      const actionTarget = laidOutById.get(link.to);
      const feedbackSource = actionTarget;
      const feedbackTarget = actionSource;
      const controlX = link.x;
      const feedbackX = link.x + 24;
      const controlSourceHandle = `control-source-${index}`;
      const controlTargetHandle = `control-target-${index}`;
      const feedbackSourceHandle = `feedback-source-${index}`;
      const feedbackTargetHandle = `feedback-target-${index}`;
      actionSource.data.ports.bottom.push({
        id: controlSourceHandle,
        type: "source",
        offset: controlX - actionSource.position.x,
      });
      actionTarget.data.ports.top.push({
        id: controlTargetHandle,
        type: "target",
        offset: controlX - actionTarget.position.x,
      });
      feedbackSource.data.ports.top.push({
        id: feedbackSourceHandle,
        type: "source",
        offset: feedbackX - feedbackSource.position.x,
      });
      feedbackTarget.data.ports.bottom.push({
        id: feedbackTargetHandle,
        type: "target",
        offset: feedbackX - feedbackTarget.position.x,
      });
      rawEdges.push(
        {
          id: `control-${index}`,
          source: link.from,
          sourceHandle: controlSourceHandle,
          target: link.to,
          targetHandle: controlTargetHandle,
          type: "signal",
          data: {
            actions: link.actions,
            actionIds: link.actions.map((action) => String(action.id)),
            onSelectAction: selectControlAction,
            labelX: controlX - 6,
            align: "right",
            color: "#d62828",
          },
          style: { stroke: "#d62828", strokeWidth: 1.8 },
          markerEnd: { type: "arrowclosed", color: "#d62828" },
        },
        {
          id: `feedback-${index}`,
          source: link.to,
          sourceHandle: feedbackSourceHandle,
          target: link.from,
          targetHandle: feedbackTargetHandle,
          type: "signal",
          data: {
            feedback: link.feedback,
            actionIds: link.actions.map((action) => String(action.id)),
            labelX: feedbackX + 6,
            align: "left",
            color: "#2f4bd8",
          },
          style: { stroke: "#2f4bd8", strokeWidth: 1.8 },
          markerEnd: { type: "arrowclosed", color: "#2f4bd8" },
        },
      );
    });

    const groupedNodes = createSubsystemGroupNodes(
      layout.nodes,
      report?.control_structure?.subsystems || [],
    );

    return {
      baseNodes: groupedNodes,
      baseEdges: rawEdges,
    };
  }, [report, selectControlAction]);

  useEffect(() => {
    if (!flowInstance.current || baseNodes.length === 0) return;
    let timer;
    const refit = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
      flowInstance.current?.fitView({ padding: 0.2 });
      }, 100);
    };
    refit();
    window.addEventListener("resize", refit);
    // Also refit when the user drags the container's resize handle.
    const observer =
      typeof ResizeObserver !== "undefined" && containerRef.current
        ? new ResizeObserver(refit)
        : null;
    observer?.observe(containerRef.current);
    return () => {
      observer?.disconnect();
      clearTimeout(timer);
      window.removeEventListener("resize", refit);
    };
  }, [baseNodes]);

  const relatedUcas = useMemo(() => {
  if (!selectedNode) {
    return [];
  }

  const allUcas = [
    ...(report?.unsafe_control_actions || []),
    ...(report?.unsupported_uca_candidates || []),
    ...(report?.failed_uca_candidates || []),
    ...(report?.unattempted_uca_candidates || []),
    ...(report?.rejected_uca_candidates || []),
  ];

  const controlActions =
    report?.control_structure
      ?.control_actions || [];

  const nodeId = String(
    selectedNode.id
  );

  const nodeType =
    selectedNode.data?.nodeType;

  // A control-action node maps directly
  // through UnsafeControlAction.control_action_id.
  if (nodeType === "control_action") {
    return allUcas.filter(
      (uca) =>
        String(uca.control_action_id) ===
        nodeId
    );
  }

  // A controller maps first to its outgoing
  // control actions, then from those actions
  // to their associated UCAs.
  if (nodeType === "controller") {
    const relatedActionIds =
      controlActions
        .filter((action) => {
          const sourceController =
            action.source_controller ||
            action.source_controller_id ||
            action.controller_id ||
            action.source;

          return (
            String(sourceController) ===
            nodeId
          );
        })
        .map(
          (action) =>
            String(action.id)
        );

    return allUcas.filter(
      (uca) =>
        relatedActionIds.includes(
          String(uca.control_action_id)
        )
    );
  }

  // A controlled process maps to the
  // control actions targeting that process.
  if (
    nodeType ===
    "controlled_process"
  ) {
    const relatedActionIds =
      controlActions
        .filter((action) => {
          const targetProcess =
            action.target_process ||
            action.target_process_id ||
            action.target;

          return (
            String(targetProcess) ===
            nodeId
          );
        })
        .map(
          (action) =>
            String(action.id)
        );

    return allUcas.filter(
      (uca) =>
        relatedActionIds.includes(
          String(uca.control_action_id)
        )
    );
  }

    return [];
  }, [
    selectedNode,
    report,
  ]);

  // --- HIGHLIGHTING ENGINE MAPPED STRICTLY TO CLICK ---
  const activeNodeId = selectedNode?.id;

  const { highlightedNodes, highlightedEdges } = useMemo(() => {
    const nodeSet = new Set();
    const edgeSet = new Set();

    if (!activeNodeId) return { highlightedNodes: nodeSet, highlightedEdges: edgeSet };

    nodeSet.add(activeNodeId);

    baseEdges.forEach((edge) => {
      const source = edge.logicalSource || edge.source;
      const target = edge.logicalTarget || edge.target;
      if (edge.data?.actionIds?.includes(String(activeNodeId))) {
        edgeSet.add(edge.id);
        nodeSet.add(source);
        nodeSet.add(target);
      }
      if (source === activeNodeId) {
        edgeSet.add(edge.id);
        nodeSet.add(target);
        if (edge.logicalSource) nodeSet.add(edge.source === source ? edge.target : edge.source);
      }
      if (target === activeNodeId) {
        edgeSet.add(edge.id);
        nodeSet.add(source);
        if (edge.logicalSource) nodeSet.add(edge.source === source ? edge.target : edge.source);
      }
    });

    return { highlightedNodes: nodeSet, highlightedEdges: edgeSet };
  }, [activeNodeId, baseEdges]);

  const finalNodes = useMemo(() => {
    const isAnyEffectActive = !!activeNodeId;
    return baseNodes.map((node) => {
      const isSubsystemNode = node.data?.nodeType === "subsystem";
      const isPartofPath = highlightedNodes.has(node.id);
      return {
        ...node,
        style: {
          ...node.style,
          opacity: isSubsystemNode || !isAnyEffectActive || isPartofPath ? 1 : 0.2,
          border: !isSubsystemNode && isPartofPath ? "2px solid #2563EB" : node.style?.border,
          boxShadow: !isSubsystemNode && isPartofPath ? "0 0 16px rgba(37, 99, 233, 0.5)" : "none",
          transition: "opacity 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease",
        },
      };
    });
  }, [baseNodes, highlightedNodes, activeNodeId]);

  const finalEdges = useMemo(() => {
    const isAnyEffectActive = !!activeNodeId;
    return baseEdges.map((edge) => {
      const isPartofPath = highlightedEdges.has(edge.id);
      return {
        ...edge,
        animated: edge.animated || isPartofPath,
        style: {
          ...edge.style,
          opacity: !isAnyEffectActive || isPartofPath ? 1 : 0.1,
          stroke: isPartofPath ? "#2563EB" : edge.style?.stroke,
          strokeWidth: isPartofPath ? 3.5 : edge.style?.strokeWidth || 1.5,
          transition: "opacity 0.2s ease, stroke 0.2s ease, stroke-width 0.2s ease",
        },
      };
    });
  }, [baseEdges, highlightedEdges, activeNodeId]);

  return (
    <div> 
      <div
        ref={containerRef}
        className="graph-canvas overflow-hidden"
        style={{ height: 650, minHeight: 300, resize: "vertical" }}
      >
        <ReactFlow
          nodes={finalNodes}       
          edges={finalEdges}       
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          fitView
          fitViewOptions={{ padding: 0.25 }}
          minZoom={0.2}
          onInit={(instance) => {
            flowInstance.current = instance;
          }}
          onNodeClick={(event, node) => setSelectedNode(node)}
          onPaneClick={() => setSelectedNode(null)}
        >
          <MiniMap />
          <Controls />
          <Background color="#BFC3AF" gap={18} size={1}/>
        </ReactFlow>
      </div>
        
      {selectedNode && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-md mt-4 transition-all duration-300">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-xl font-bold text-slate-800">
                {selectedNode.data.label}
              </h3>
              
              <p className="text-sm font-medium text-slate-400 mt-0.5">
                {selectedNode.data?.nodeType === "controller"
                ? "Controller"
                : selectedNode.data?.nodeType === "control_action"
                ? "Control Action"
                : selectedNode.data?.nodeType === "controlled_process"
                ? "Controlled Process"
                : "Control Structure Component"}
              </p>
            </div>
            <button
              onClick={() => setSelectedNode(null)}
              className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition"
            >
              Dismiss
            </button>
          </div>

          {selectedNode.data?.nodeType === "control_action" && (
            <ControlActionUcaPanel
              controlAction={selectedNode.data.item}
              ucas={relatedUcas}
              isGenerating={generatingActionId === selectedNode.id}
              error={generationError}
              onGenerate={(regenerate) => onGenerateUcas?.(selectedNode.id, regenerate)}
            />
          )}
          <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Node Context ID</div>
              <div className="mt-1.5 font-mono text-xs text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-200/60 break-all">{selectedNode.id}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

