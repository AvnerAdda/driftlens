export type EdgeType =
  | "schema-binding"
  | "type-mapping"
  | "contract-reference"
  | "static-import"
  | "dynamic-import"
  | "implicit"
  | "inferred";

export interface EdgeMetadata {
  type: EdgeType;
  confidence: number;
  sourceFile: string;
  line: number;
  scope: "runtime" | "dev" | "test" | "build";
  direct: boolean;
}

export interface NodeMetadata {
  kind: string;
  typeSignature?: string;
  documentation?: string;
  sourceFile: string;
  line: number;
  commitHash?: string;
}

export interface DependencyGraph {
  nodes: Map<string, NodeMetadata>;
  edges: Map<string, Set<string>>;
  reverseEdges: Map<string, Set<string>>;
}

export interface DependencyGraphJSON {
  nodes: Record<string, NodeMetadata>;
  edges: Record<string, string[]>;
  version: number;
}
