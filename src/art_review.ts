type Recommendation = "keep" | "downgrade" | "discard";

type ReviewResponse = {
  recommendation: Recommendation;
  supporting_points: string[];
  challenge_points: string[];
  adjusted_confidence_multiplier: number;
  iterations_used: number;
  tool_calls: Array<Record<string, unknown>>;
};

type ReviewPayload = {
  mode?: string;
  thesis?: {
    thesis_id?: string;
    scope_key?: string;
    symbol?: string;
    conviction?: number;
    primary_horizon_days?: number;
    horizon_days?: number;
    direction?: string;
    narrative?: string;
    why_now?: string;
    drivers?: string[];
    quant_signals?: Array<Record<string, unknown>>;
    risks?: string[];
  };
  window?: {
    start?: string | null;
    end?: string | null;
  };
  max_iterations?: number;
};

function _asFiniteNumber(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return v;
}

function _isGenericRiskText(v: string): boolean {
  const s = v.trim().toLowerCase();
  if (!s) return true;
  if (s.length < 16) return true;
  const genericTokens = ['risk', 'volatility', 'macro', 'market', 'uncertainty', 'sentiment', 'headline'];
  return genericTokens.some((tok) => s === tok || s.includes(` ${tok}`) || s.startsWith(`${tok} `));
}

export function makeResponse(payload: ReviewPayload | null): ReviewResponse {
  const thesisId = payload?.thesis?.thesis_id ?? "unknown_thesis";
  const symbol = payload?.thesis?.symbol ?? payload?.thesis?.scope_key ?? "unknown_symbol";
  const conviction = _asFiniteNumber(payload?.thesis?.conviction, 0.5);
  const horizonDays = _asFiniteNumber(payload?.thesis?.primary_horizon_days ?? payload?.thesis?.horizon_days, 21);
  const direction = typeof payload?.thesis?.direction === 'string' ? payload.thesis.direction : 'unknown';
  const driversCount = Array.isArray(payload?.thesis?.drivers) ? payload!.thesis!.drivers!.length : 0;
  const signalCount = Array.isArray(payload?.thesis?.quant_signals) ? payload!.thesis!.quant_signals!.length : 0;
  const risks = Array.isArray(payload?.thesis?.risks) ? payload!.thesis!.risks!.map((x) => String(x)) : [];
  const risksCount = risks.length;
  const narrativeLen = typeof payload?.thesis?.narrative === 'string' ? payload.thesis.narrative.trim().length : 0;
  const whyNowLen = typeof payload?.thesis?.why_now === 'string' ? payload.thesis.why_now.trim().length : 0;

  let recommendation: Recommendation = 'keep';
  let multiplier = 1.0;

  const supporting_points: string[] = [
    `Dexter deterministic review for ${thesisId} (${symbol}).`,
    `Conviction=${conviction.toFixed(2)}, horizon_days=${Math.round(horizonDays)}, direction=${direction}.`,
  ];
  const challenge_points: string[] = [];

  const sparseEvidence = driversCount === 0 && signalCount === 0 && narrativeLen < 40 && whyNowLen < 30;
  const lowSignalCoverage = signalCount <= 1;
  const lowConviction = conviction < 0.5;
  const veryLowConviction = conviction < 0.18;
  const longHorizon = horizonDays >= 21;
  const weakStructure = (driversCount + signalCount) <= 2 && narrativeLen < 90;
  const genericRiskCount = risks.filter(_isGenericRiskText).length;
  const weakRiskArticulation = risksCount === 0 || risksCount < 2 || genericRiskCount >= risksCount;
  const unusuallyStrongSupport = driversCount >= 3 && signalCount >= 2 && narrativeLen >= 120 && risksCount >= 2;

  if (lowConviction) {
    challenge_points.push('Conviction is below 0.50 and requires stricter reviewer scrutiny.');
  }

  if (lowSignalCoverage) {
    challenge_points.push('Quant signal coverage is limited (0-1 signals), reducing confirmation strength.');
  }

  if (weakRiskArticulation) {
    challenge_points.push('Risk articulation is sparse or missing, reducing confidence in downside planning.');
  }

  if (longHorizon && weakStructure) {
    challenge_points.push('Long horizon with weak supporting structure increases regime drift risk.');
  }

  if (veryLowConviction && (sparseEvidence || weakRiskArticulation) && longHorizon) {
    recommendation = 'discard';
    multiplier = 0.5;
    challenge_points.push('Clearly weak case: very low conviction with sparse supporting evidence.');
  } else if (lowConviction && longHorizon && !unusuallyStrongSupport) {
    recommendation = 'downgrade';
    multiplier = 0.78;
  } else if (lowConviction) {
    recommendation = 'downgrade';
    multiplier = 0.82;
  } else if (longHorizon && weakStructure) {
    recommendation = 'downgrade';
    multiplier = 0.85;
  }

  if (recommendation === 'keep') {
    supporting_points.push('Thesis retained after deterministic risk/structure checks.');
    if (driversCount > 0 || signalCount > 0) {
      supporting_points.push(`Supporting structure present: drivers=${driversCount}, signals=${signalCount}.`);
    }
    if (risksCount > 0) {
      supporting_points.push(`Risk framing present with ${risksCount} explicit risk point(s).`);
    }
    supporting_points.push('No deterministic risk flags triggered.');
  }

  return {
    recommendation,
    supporting_points,
    challenge_points,
    adjusted_confidence_multiplier: multiplier,
    iterations_used: 1,
    tool_calls: [],
  };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function runOneShotReview(rawInput: string): Promise<ReviewResponse> {
  const raw = rawInput.trim();
  if (!raw) {
    return {
      recommendation: "keep",
      supporting_points: ["Dexter one-shot review received empty stdin payload."],
      challenge_points: ["Malformed input: empty stdin payload."],
      adjusted_confidence_multiplier: 1.0,
      iterations_used: 1,
      tool_calls: [],
    };
  }

  let parsed: ReviewPayload;
  try {
    parsed = JSON.parse(raw) as ReviewPayload;
  } catch {
    return {
      recommendation: "downgrade",
      supporting_points: ["Dexter one-shot review could not parse request payload."],
      challenge_points: ["Malformed input: invalid JSON."],
      adjusted_confidence_multiplier: 1.0,
      iterations_used: 1,
      tool_calls: [],
    };
  }

  return makeResponse(parsed);
}

async function main() {
  try {
    const raw = await readStdin();
    const response = await runOneShotReview(raw);
    process.stdout.write(JSON.stringify(response));
  } catch {
    const fallback: ReviewResponse = {
      recommendation: "downgrade",
      supporting_points: ["Dexter one-shot review encountered an unexpected runtime error."],
      challenge_points: ["Wrapper runtime error while handling input."],
      adjusted_confidence_multiplier: 1.0,
      iterations_used: 1,
      tool_calls: [],
    };
    process.stdout.write(JSON.stringify(fallback));
  }
}

if (import.meta.main) {
  void main();
}
