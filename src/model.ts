export const entityKinds=['person','office','object','place'] as const;
export const claimKinds=['appointment','presence','use'] as const;
export const styles=['drama','explanation'] as const;
export const forms=['narrator','dialogue','note'] as const;
export const views=['asserted','fiction','question','hypothesis','negated'] as const;
export const sources=['primary','commentary'] as const;
export type EntityKind=typeof entityKinds[number];
export type ClaimKind=typeof claimKinds[number];
export type Style=typeof styles[number];
export type Form=typeof forms[number];
export type View=typeof views[number];

export interface Span {
  start:number;
  end:number;
  quote:string;
}
export interface Alias {
  word:string;
  from:number|null;
  through:number|null;
}
export interface Entity {
  id:string;
  kind:EntityKind;
  name:string;
  aliases:Alias[];
}
export interface YearRule {
  name:string;
  first:number;
  last:number;
}
export interface Source {
  id:string;
  edition:string;
  credit:string;
  kind:typeof sources[number];
  text:string;
  /** 文献在转述链中的称呼，如「札记」「原信」，用于把帧语中的说话层定位到文献 */
  labels?:string[];
}
export type CitationLayer='direct'|'hearsay'|'narrative';
export interface Relation {
  kind:ClaimKind;
  subject:string;
  object:string;
}
export interface Attestation extends Relation {
  id:string;
  year:number;
  polarity:'supports'|'contradicts';
  document:string;
  span:Span;
  /** direct=作者本人直接陈述；hearsay=文献转引他人；narrative=文献自身叙述 */
  layer?:CitationLayer;
}
export interface Cue {
  id:string;
  at:number;
  ends:number;
  form:Form;
  speaker:string|null;
  text:string;
}
export interface Scene {
  id:string;
  title:string;
  style:Style;
  anchorYear:number|null;
  cues:Cue[];
}
export interface Work {
  id:string;
  entities:Entity[];
  years:YearRule[];
  sources:Source[];
  attestations:Attestation[];
  scenes:Scene[];
}
export interface Piece {
  id:string;
  scene:string;
  cue:string;
  span:Span;
}
export interface Candidate extends Relation, Piece {
  view:View;
  year:number;
  yearEvidence:Piece|null;
  subjectEvidence:Piece;
  objectEvidence:Piece;
  predicate:Span;
  audience:Style;
  speaker:string|null;
  /** 候选来自内层直接确认引文（如史官原信中的确认）时的分层标记 */
  layer?:CandidateLayer;
}
export interface CandidateLayer {
  kind:'direct-confirmation';
  speaker:string|null;
  /** 帧语所指向的文献编号（如原信），无法定位时为 null */
  document:string|null;
}
export interface Alert {
  id:string;
  kind:'unclosed-delimiter'|'ambiguous-subject'|'ambiguous-object'|'unknown-year'|'mixed-predicate'|'unparsed-relation';
  scene:string;
  cue:string;
  span:Span;
  detail:string;
}
export interface Check {
  assertion:Candidate;
  support:Attestation[];
  contrary:Attestation[];
  background:Attestation[];
  state:'matched'|'unsupported'|'contested'|'fiction'|'nonassertion';
}
export interface Review {
  assertion:string;
  role:'researcher'|'advisor';
  reviewer:string;
  disposition:'approve'|'hold';
  fingerprint:string;
  note:string;
}
export interface Desk {
  schema:1;
  work:Work;
  checks:Check[];
  alerts:Alert[];
  fingerprint:string;
  reviews:Review[];
}
export interface CueRef {
  scene:Scene;
  cue:Cue;
}
