export type EvidenceGrade = 'R' | 'B' | 'O' | 'E';
export type ControlPriority = 'P0' | 'P1' | 'P2' | 'P3';
export type ControlStatus = 'P' | 'PA' | 'F' | 'NT' | 'NA';

export interface SourceRef {
  title: string;
  url: string;
}

export interface ControlDefinition {
  id: string;
  moduleId: string;
  moduleName: string;
  name: string;
  target: string;
  grade: EvidenceGrade;
  priority: ControlPriority;
  weight: number;
  sources: string[];
}

export interface ModuleDefinition {
  id: string;
  name: string;
  baseline: EvidenceGrade;
  sources: string[];
  controls: ReadonlyArray<readonly [string, string, string, EvidenceGrade?, ControlPriority?]>;
}

export interface RemediationAdvisory {
  actionType: string;
  targetLayer: string;
  exactTargets: string[];
  patchInstructions: string;
  verificationCommand: string;
  rollbackNote: string;
}

export interface EvaluatedControl extends ControlDefinition {
  status: ControlStatus;
  observedEvidence: string;
  agentFix: RemediationAdvisory | null;
}

export interface AuditScores {
  counts: Record<ControlStatus, number>;
  weights: {
    pass: number;
    partial: number;
    fail: number;
    notTested: number;
    excludedE: number;
    excludedNA: number;
    tested: number;
  };
  readinessPct: number;
  coveragePct: number;
  p0UnresolvedCount: number;
  unresolvedP0Ids: string[];
}

export interface AuditProgressEvent {
  phase: string;
  pct: number;
  message: string;
}

export interface AuditResponsePayload {
  targetUrl: string;
  hostname: string;
  auditedAt: string;
  durationMs: number;
  sampleStats: {
    crawledUrls: number;
    renderedPages: number;
    sitemapUrlsDiscovered: number;
    platform: {
      cloudflare: boolean;
      blogger: boolean;
      detectedServer: string | null;
    };
  };
  scores: AuditScores;
  evaluations: EvaluatedControl[];
  findingsQueue: EvaluatedControl[];
  htmlFile: string;
  pdfFile: string;
  auditMode?: 'server-full' | 'browser-static';
  htmlContent?: string;
}
