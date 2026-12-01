import { createContext, useContext, type ReactNode } from "react";

/**
 * S16 (RAM fix 3): the Style panel body stays mounted across selection changes; only the components that hold local
 * state (half-typed drafts, link toggles, open popovers / dialogs / disclosures, in-flight imports) are keyed, so they
 * start clean for the newly selected node. `node` = the selected node id (props / disclosure state); `target` = node
 * id + breakpoint + state (drafts that write to the current breakpoint / state). Two contexts, so a breakpoint switch
 * does not re-render the node-keyed components. Outside the panel both keys are "".
 */
const NodeKeyContext = createContext("");
const TargetKeyContext = createContext("");

export function StateKeyProvider({ node, target, children }: { node: string; target: string; children: ReactNode }) {
  return (
    <NodeKeyContext.Provider value={node}>
      <TargetKeyContext.Provider value={target}>{children}</TargetKeyContext.Provider>
    </NodeKeyContext.Provider>
  );
}

export function useStateKey(kind: "node" | "target"): string {
  // Both contexts are always read (stable hook order); only the asked one is returned.
  const node = useContext(NodeKeyContext);
  const target = useContext(TargetKeyContext);
  return kind === "node" ? node : target;
}

/** `Inner` remounts (drops its local state) whenever the panel's `kind` key changes. */
export function keyedBy<P extends object>(kind: "node" | "target", Inner: (props: P) => ReactNode, name: string) {
  const Keyed =
    kind === "node"
      ? function KeyedByNode(props: P) {
          return <Inner key={useContext(NodeKeyContext)} {...props} />;
        }
      : function KeyedByTarget(props: P) {
          return <Inner key={useContext(TargetKeyContext)} {...props} />;
        };
  (Keyed as { displayName?: string }).displayName = name;
  return Keyed;
}
