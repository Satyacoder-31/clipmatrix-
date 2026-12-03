export interface RewardCalculationResult {
  rewardAmount: number;
  grossReward: number;
  platformFee: number;
  billableViews: number;
  totalViews: number;
  calculationDetails: string;
  breakdown: {
    baseReward: number;
    cpmReward: number;
    milestoneBonus: number;
    platformFee: number;
    capApplied: boolean;
    viewCapApplied: boolean;
  };
}

export const PLATFORM_FEE_PERCENT = 3;
export const PLATFORM_FEE_RATE = 0.03;
export const MAX_EARNING_VIEWS_PER_VIDEO = 50000;

/**
 * Caps billable views for earning calculations at 50,000 views per video.
 * Views above 50,000 are still counted in metrics and tier progress, but do not generate additional earnings.
 */
export function getBillableViews(views: number): number {
  return Math.min(Math.max(0, Number(views) || 0), MAX_EARNING_VIEWS_PER_VIDEO);
}

/**
 * Calculates gross CPM reward for a single clip, capping earning views at 50,000.
 */
export function calculateCappedCpmGross(views: number, cpmRate = 0.5): number {
  const rate = cpmRate > 0 ? cpmRate : 0.5;
  return Number(((getBillableViews(views) / 1000) * rate).toFixed(2));
}

/**
 * Calculates net CPM reward after deducting the 3% platform fee, capped at 50,000 views per video.
 */
export function calculateCappedCpmNet(views: number, cpmRate = 0.5): number {
  const gross = calculateCappedCpmGross(views, cpmRate);
  const fee = Number((gross * PLATFORM_FEE_RATE).toFixed(2));
  return Number((gross - fee).toFixed(2));
}

/**
 * Resolves the effective net reward for a submission (what gets credited/paid to clipper),
 * enforcing the 50K per-video earning view cap without double-deducting the 3% fee.
 */
export function getCappedSubNetReward(submission: {
  rewardEarned?: number | null;
  verifiedViews?: number | null;
  reportedViews?: number | null;
  campaign?: { cpmRate?: number | null; rewardModel?: string | null } | null;
}): number {
  const views = submission.verifiedViews || submission.reportedViews || 0;
  const cpmRate =
    submission.campaign?.cpmRate && submission.campaign.cpmRate > 0
      ? submission.campaign.cpmRate
      : 0.5;
  const maxCappedNet = calculateCappedCpmNet(views, cpmRate);
  const stored = Number(submission.rewardEarned || 0);
  if (stored > 0) {
    const model = (submission.campaign?.rewardModel || 'CPM').toUpperCase();
    if (model === 'CPM' && views > MAX_EARNING_VIEWS_PER_VIDEO) {
      return Math.min(stored, maxCappedNet);
    }
    return Number(stored.toFixed(2));
  }
  return maxCappedNet;
}

/**
 * Resolves the effective gross reward (pre-3%-fee) for a submission, enforcing the 50K per-video
 * earning view cap even if a legacy database row stored a higher uncapped amount.
 */
export function getCappedSubGrossReward(submission: {
  rewardEarned?: number | null;
  verifiedViews?: number | null;
  reportedViews?: number | null;
  campaign?: { cpmRate?: number | null; rewardModel?: string | null } | null;
}): number {
  const views = submission.verifiedViews || submission.reportedViews || 0;
  const cpmRate =
    submission.campaign?.cpmRate && submission.campaign.cpmRate > 0
      ? submission.campaign.cpmRate
      : 0.5;
  const maxCappedGross = calculateCappedCpmGross(views, cpmRate);
  const stored = Number(submission.rewardEarned || 0);
  if (stored > 0) {
    const storedAsGross = Number((stored / (1 - PLATFORM_FEE_RATE)).toFixed(2));
    const model = (submission.campaign?.rewardModel || 'CPM').toUpperCase();
    if (model === 'CPM' && views > MAX_EARNING_VIEWS_PER_VIDEO) {
      return Math.min(storedAsGross, maxCappedGross);
    }
    return storedAsGross;
  }
  return maxCappedGross;
}

export interface CampaignRewardConfig {
  rewardModel: 'CPM' | 'FIXED' | 'MILESTONE' | 'HYBRID' | string;
  rewardPerClip: number;       // For FIXED & HYBRID base ($)
  cpmRate: number;             // For CPM & HYBRID ($ per 1,000 views, default $0.50)
  milestoneRulesJson?: string | null;
  maxRewardPerClip: number;    // Cap per single video submission ($)
  remainingBudget: number;     // Campaign remaining balance ($)
}

/**
 * Calculates earnings for a submission based on verified views and campaign reward rules.
 * Default platform rate: $0.50 CPM ($0.50 per 1,000 verified views).
 * Per-video earning stops once a clip crosses 50,000 views (excess views are still counted, not paid).
 * Deducts 3% platform fee to determine net creator payout.
 */
export function calculateSubmissionReward(
  config: CampaignRewardConfig,
  verifiedViews: number
): RewardCalculationResult {
  let reward = 0;
  let baseReward = 0;
  let cpmReward = 0;
  let milestoneBonus = 0;
  let calculationDetails = '';

  const totalViews = Math.max(0, Number(verifiedViews) || 0);
  const billableViews = getBillableViews(totalViews);
  const viewCapApplied = totalViews > MAX_EARNING_VIEWS_PER_VIDEO;

  const model = (config.rewardModel || 'CPM').toUpperCase();
  const cpmRate = config.cpmRate > 0 ? config.cpmRate : 0.5;

  switch (model) {
    case 'FIXED':
      baseReward = config.rewardPerClip || 10;
      reward = baseReward;
      calculationDetails = `Fixed reward: $${baseReward.toFixed(2)} on approval`;
      break;

    case 'CPM':
    default:
      // Model B: CPM based on billable verified views (capped at 50,000 views per video)
      cpmReward = Number(((billableViews / 1000) * cpmRate).toFixed(2));
      reward = cpmReward;
      calculationDetails = viewCapApplied
        ? `CPM reward: (${billableViews.toLocaleString()} billable views / 1,000) × $${cpmRate.toFixed(2)} = $${cpmReward.toFixed(2)} (Capped at ${MAX_EARNING_VIEWS_PER_VIDEO.toLocaleString()} earning views; ${totalViews.toLocaleString()} total views counted)`
        : `CPM reward: (${billableViews.toLocaleString()} views / 1,000) × $${cpmRate.toFixed(2)} = $${cpmReward.toFixed(2)}`;
      break;

    case 'MILESTONE':
      try {
        const milestones: Array<{ views: number; reward: number }> = config.milestoneRulesJson
          ? JSON.parse(config.milestoneRulesJson)
          : [
              { views: 10000, reward: 5 },
              { views: 50000, reward: 25 },
              { views: 100000, reward: 50 },
              { views: 500000, reward: 250 },
              { views: 1000000, reward: 500 },
            ];

        for (const m of milestones.sort((a, b) => b.views - a.views)) {
          if (billableViews >= m.views) {
            milestoneBonus = m.reward;
            calculationDetails = `Milestone achieved: ${m.views.toLocaleString()}+ views tier earned $${m.reward.toFixed(2)}`;
            break;
          }
        }
        reward = milestoneBonus;
        if (!calculationDetails) {
          calculationDetails = `Minimum milestone not reached yet (Requires ${milestones[0]?.views.toLocaleString() || 10000} views)`;
        }
        if (viewCapApplied) {
          calculationDetails += ` (Earning views capped at ${MAX_EARNING_VIEWS_PER_VIDEO.toLocaleString()}; ${totalViews.toLocaleString()} total views counted)`;
        }
      } catch {
        reward = 0;
        calculationDetails = 'Milestone parsing error';
      }
      break;

    case 'HYBRID':
      baseReward = config.rewardPerClip || 5;
      cpmReward = Number(((billableViews / 1000) * cpmRate).toFixed(2));
      reward = Number((baseReward + cpmReward).toFixed(2));
      calculationDetails = viewCapApplied
        ? `Hybrid: Base $${baseReward.toFixed(2)} + (${billableViews.toLocaleString()} billable views / 1,000 × $${cpmRate.toFixed(2)}) = $${reward.toFixed(2)} (Earning views capped at ${MAX_EARNING_VIEWS_PER_VIDEO.toLocaleString()}; ${totalViews.toLocaleString()} total views counted)`
        : `Hybrid: Base $${baseReward.toFixed(2)} + (${billableViews.toLocaleString()} views / 1,000 × $${cpmRate.toFixed(2)}) = $${reward.toFixed(2)}`;
      break;
  }

  // Enforce Max Cap per clip
  let capApplied = false;
  if (config.maxRewardPerClip > 0 && reward > config.maxRewardPerClip) {
    reward = config.maxRewardPerClip;
    capApplied = true;
    calculationDetails += ` (Capped at maximum limit of $${config.maxRewardPerClip.toFixed(2)})`;
  }

  // Enforce remaining campaign budget limit
  if (config.remainingBudget !== undefined && reward > config.remainingBudget) {
    reward = Math.max(0, config.remainingBudget);
    calculationDetails += ` (Restricted by remaining campaign budget of $${reward.toFixed(2)})`;
  }

  const grossReward = Math.max(0, Number(reward.toFixed(2)));
  const platformFee = Number((grossReward * PLATFORM_FEE_RATE).toFixed(2));
  const netReward = Math.max(0, Number((grossReward - platformFee).toFixed(2)));

  calculationDetails += ` | Platform Fee (3%): -$${platformFee.toFixed(2)} | Net Creator Payout: $${netReward.toFixed(2)}`;

  return {
    rewardAmount: netReward,
    grossReward,
    platformFee,
    billableViews,
    totalViews,
    calculationDetails,
    breakdown: {
      baseReward,
      cpmReward,
      milestoneBonus,
      platformFee,
      capApplied: capApplied || viewCapApplied,
      viewCapApplied,
    },
  };
}

/**
 * Clipper Tier Badges / Level rules:
 * - Elite Clipper: >= 2,000,000 approved views (2M+)
 * - Pro Clipper: >= 500,000 approved views (500k+)
 * - Clipper: starting level (< 500k views)
 */
export interface ClipperTierInfo {
  code: 'CLIPPER' | 'PRO_CLIPPER' | 'ELITE_CLIPPER';
  label: 'Clipper' | 'Pro Clipper' | 'Elite Clipper';
  minViews: number;
  badgeColor: string;
  nextTier: string | null;
  viewsNeeded: number;
}

export function getClipperTier(approvedViews: number): ClipperTierInfo {
  const views = Math.max(0, Number(approvedViews) || 0);
  if (views >= 2000000) {
    return {
      code: 'ELITE_CLIPPER',
      label: 'Elite Clipper',
      minViews: 2000000,
      badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
      nextTier: null,
      viewsNeeded: 0,
    };
  }
  if (views >= 500000) {
    return {
      code: 'PRO_CLIPPER',
      label: 'Pro Clipper',
      minViews: 500000,
      badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
      nextTier: 'Elite Clipper (2M+ views)',
      viewsNeeded: 2000000 - views,
    };
  }
  return {
    code: 'CLIPPER',
    label: 'Clipper',
    minViews: 0,
    badgeColor: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
    nextTier: 'Pro Clipper (500K+ views)',
    viewsNeeded: 500000 - views,
  };
}
