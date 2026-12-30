import type { Substance } from "./chem";
import cids from "./known-cid.json";

const KNOWN_CID = cids as Record<string, number>;

export type SourceLink = { label: string; url: string };

/** 물질 자료를 가져온 곳으로 가는 주소. 출처가 적혀 있으면 그것을, 없으면 번호로 만들고, 그것도 없으면 PubChem 검색으로 연결한다. */
export function sourceLink(s: Substance): SourceLink | null {
  if (s.kind !== "real") return null;
  if (s.source?.url) return { label: s.source.label, url: s.source.url };
  const id = s.id;
  let m: RegExpExecArray | null;
  if ((m = /^[wkq](\d+)$/.exec(id))) return { label: `위키데이터 Q${m[1]}`, url: `https://www.wikidata.org/wiki/Q${m[1]}` };
  if ((m = /^[pu](\d+)$/.exec(id))) return { label: `PubChem CID ${m[1]}`, url: `https://pubchem.ncbi.nlm.nih.gov/compound/${m[1]}` };
  if ((m = /^c(\d+)$/.exec(id))) return { label: `ChEBI ${m[1]}`, url: `https://www.ebi.ac.uk/chebi/searchId.do?chebiId=CHEBI:${m[1]}` };
  if ((m = /^m([A-Z][0-9A-Z]{5})(?:_\d+_\d+)?$/.exec(id))) return { label: `UniProt ${m[1]}`, url: `https://www.uniprot.org/uniprotkb/${m[1]}` };
  if ((m = /^m([A-Z]{1,2}_?\d+)_(\d+)$/.exec(id))) return { label: `NCBI ${m[1]}.${m[2]}`, url: `https://www.ncbi.nlm.nih.gov/nuccore/${m[1]}.${m[2]}` };
  if (KNOWN_CID[id]) return { label: `PubChem CID ${KNOWN_CID[id]}`, url: `https://pubchem.ncbi.nlm.nih.gov/compound/${KNOWN_CID[id]}` };
  const q = encodeURIComponent(s.formula);
  return { label: "PubChem 검색", url: `https://pubchem.ncbi.nlm.nih.gov/#query=${q}` };
}
