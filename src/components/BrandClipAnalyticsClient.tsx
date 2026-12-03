'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ExternalLink,
  Share2,
  Filter,
  KeyRound,
  Users,
  Eye,
  Film,
  UserX,
  Search,
  ChevronDown,
  ChevronUp,
  BarChart3,
} from 'lucide-react';

export type BrandTabMode = 'clips' | 'accounts' | 'inactive';

interface BrandAccountClip {
  id: string;
  submissionNumber: string;
  title: string;
  videoUrl: string;
  platform: string;
  verifiedViews: number;
  submittedAt: string;
  campaignTitle: string;
}

interface BrandAccountItem {
  id: string;
  handle: string;
  platform: string;
  totalReels: number;
  totalViews: number;
  avgViews: number;
  hasPosted: boolean;
  verified: boolean;
  accountSource: 'POSTED_CLIPS' | 'CONNECTED_ACCOUNT' | 'PROFILE_HANDLE' | 'CAMPAIGN_PARTICIPANT';
  lastPostedAt: string | null;
  joinedAt: string | null;
  campaigns: string[];
  clips: BrandAccountClip[];
}

interface BrandAccountSummary {
  totalAccounts: number;
  activeAccounts: number;
  inactiveAccounts: number;
  totalReels: number;
  totalVerifiedViews: number;
}

function getSourceLabel(source: BrandAccountItem['accountSource']) {
  if (source === 'CONNECTED_ACCOUNT') return 'Connected Account';
  if (source === 'PROFILE_HANDLE') return 'Registered Profile';
  if (source === 'CAMPAIGN_PARTICIPANT') return 'Joined Campaign';
  return 'Active Poster';
}

export default function BrandClipAnalyticsClient({
  defaultTab = 'clips',
}: {
  defaultTab?: BrandTabMode;
}) {
  const searchParams = useSearchParams();
  const initialCampId = searchParams.get('campaignId') || 'ALL';
  const urlTab = searchParams.get('tab') as BrandTabMode | null;

  const [activeTab, setActiveTab] = useState<BrandTabMode>(
    urlTab === 'clips' || urlTab === 'accounts' || urlTab === 'inactive' ? urlTab : defaultTab
  );
  const [accountActivityFilter, setAccountActivityFilter] = useState<'ALL' | 'POSTED' | 'ZERO'>('ALL');
  const [selectedCampaignId, setSelectedCampaignId] = useState(initialCampId);
  const [selectedPlatform, setSelectedPlatform] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedAccountIds, setExpandedAccountIds] = useState<Record<string, boolean>>({});

  const [submissions, setSubmissions] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<BrandAccountItem[]>([]);
  const [summary, setSummary] = useState<BrandAccountSummary>({
    totalAccounts: 0,
    activeAccounts: 0,
    inactiveAccounts: 0,
    totalReels: 0,
    totalVerifiedViews: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (urlTab === 'clips' || urlTab === 'accounts' || urlTab === 'inactive') {
      setActiveTab(urlTab);
    }
  }, [urlTab]);

  useEffect(() => {
    setLoading(true);
    const subParams = new URLSearchParams();
    subParams.set('portal', 'brand');
    if (selectedCampaignId !== 'ALL') subParams.set('campaignId', selectedCampaignId);
    if (selectedPlatform !== 'ALL') subParams.set('platform', selectedPlatform);

    const accParams = new URLSearchParams();
    if (selectedCampaignId !== 'ALL') accParams.set('campaignId', selectedCampaignId);
    if (selectedPlatform !== 'ALL') accParams.set('platform', selectedPlatform);

    Promise.all([
      fetch(`/api/submissions?${subParams.toString()}`).then((r) => r.json()),
      fetch(`/api/brand/accounts?${accParams.toString()}`).then((r) => r.json()),
      fetch('/api/campaigns?portal=brand').then((r) => r.json()),
    ])
      .then(([subData, accData, campData]) => {
        if (subData.submissions) setSubmissions(subData.submissions);
        if (accData.accounts) setAccounts(accData.accounts);
        if (accData.summary) setSummary(accData.summary);
        if (campData.campaigns) {
          setCampaigns(campData.campaigns.filter((c: any) => c.isUnlocked));
        }
      })
      .finally(() => setLoading(false));
  }, [selectedCampaignId, selectedPlatform]);

  const queryLower = searchQuery.trim().toLowerCase();

  const filteredSubmissions = useMemo(() => {
    if (!queryLower) return submissions;
    return submissions.filter((sub) => {
      return (
        sub.clipperAccount?.toLowerCase().includes(queryLower) ||
        sub.title?.toLowerCase().includes(queryLower) ||
        sub.submissionNumber?.toLowerCase().includes(queryLower) ||
        sub.campaign?.title?.toLowerCase().includes(queryLower)
      );
    });
  }, [submissions, queryLower]);

  const filteredAccounts = useMemo(() => {
    return accounts.filter((acc) => {
      if (activeTab === 'inactive' && acc.totalReels > 0) return false;
      if (activeTab === 'accounts') {
        if (accountActivityFilter === 'POSTED' && acc.totalReels === 0) return false;
        if (accountActivityFilter === 'ZERO' && acc.totalReels > 0) return false;
      }
      if (!queryLower) return true;
      return (
        acc.handle.toLowerCase().includes(queryLower) ||
        acc.platform.toLowerCase().includes(queryLower) ||
        acc.campaigns.some((c) => c.toLowerCase().includes(queryLower))
      );
    });
  }, [accounts, activeTab, accountActivityFilter, queryLower]);

  const activeAccountsCount = useMemo(
    () => accounts.filter((a) => a.totalReels > 0).length,
    [accounts]
  );
  const inactiveAccountsCount = useMemo(
    () => accounts.filter((a) => a.totalReels === 0).length,
    [accounts]
  );

  const toggleExpandAccount = (id: string) => {
    setExpandedAccountIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-white/[0.08]">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-mono font-bold mb-2">
            <Share2 className="w-3.5 h-3.5" />
            <span>CREATOR SOCIAL REACH & ACCOUNT ANALYTICS</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-display">
            Viral Social Clips & Clipper Accounts
          </h1>
          <p className="text-xs sm:text-sm text-purple-200/70 mt-1">
            Monitor live and pending clips, analyze total reels and views per clipper account, and track accounts with zero reels posted.
          </p>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search @account or clip..."
              className="pl-8 pr-3 py-2 rounded-xl bg-[#0f1322] border border-white/10 text-xs text-slate-200 placeholder-slate-500 outline-none focus:border-cyan-400 w-48"
            />
          </div>

          <select
            value={selectedPlatform}
            onChange={(e) => setSelectedPlatform(e.target.value)}
            className="bg-[#0f1322] border border-white/10 text-xs text-slate-300 rounded-xl px-3 py-2 outline-none focus:border-cyan-400 cursor-pointer"
          >
            <option value="ALL">All Platforms</option>
            <option value="INSTAGRAM">Instagram</option>
            <option value="YOUTUBE">YouTube</option>
            <option value="TIKTOK">TikTok</option>
          </select>

          {campaigns.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-purple-400" />
              <select
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="bg-[#0f1322] border border-white/10 text-xs text-slate-300 rounded-xl px-3 py-2 outline-none focus:border-cyan-400 cursor-pointer"
              >
                <option value="ALL">All Brand Campaigns</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setActiveTab('clips')}
          className="text-left p-4 rounded-2xl bg-[#140c26] border border-purple-900/50 hover:border-cyan-500/40 transition-colors cursor-pointer"
        >
          <div className="text-[11px] text-purple-300 font-medium flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-cyan-400" />
            <span>Total Social Clips</span>
          </div>
          <div className="text-2xl font-extrabold text-white font-display mt-1">
            {summary.totalReels}
          </div>
          <div className="text-[10px] text-cyan-300/70 font-mono">Live & Pending Clips</div>
        </button>

        <div className="p-4 rounded-2xl bg-[#140c26] border border-purple-900/50">
          <div className="text-[11px] text-purple-300 font-medium flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-emerald-400" />
            <span>Verified Reach</span>
          </div>
          <div className="text-2xl font-extrabold text-emerald-400 font-display mt-1">
            {summary.totalVerifiedViews.toLocaleString()}
          </div>
          <div className="text-[10px] text-emerald-300/70 font-mono">Total Audited Views</div>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab('accounts');
            setAccountActivityFilter('POSTED');
          }}
          className="text-left p-4 rounded-2xl bg-[#140c26] border border-purple-900/50 hover:border-purple-500/50 transition-colors cursor-pointer"
        >
          <div className="text-[11px] text-purple-300 font-medium flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-purple-400" />
            <span>Active Accounts</span>
          </div>
          <div className="text-2xl font-extrabold text-white font-display mt-1">
            {summary.activeAccounts}
          </div>
          <div className="text-[10px] text-purple-300/70 font-mono">Posted 1+ Reels</div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('inactive')}
          className="text-left p-4 rounded-2xl bg-[#140c26] border border-amber-500/30 hover:border-amber-400/60 transition-colors cursor-pointer"
        >
          <div className="text-[11px] text-amber-200 font-medium flex items-center gap-1.5">
            <UserX className="w-3.5 h-3.5 text-amber-400" />
            <span>Not Posted Yet</span>
          </div>
          <div className="text-2xl font-extrabold text-amber-300 font-display mt-1">
            {summary.inactiveAccounts}
          </div>
          <div className="text-[10px] text-amber-300/70 font-mono">Accounts With 0 Reels</div>
        </button>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-[#0d1122] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => setActiveTab('clips')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'clips'
                ? 'bg-gradient-to-r from-purple-600 to-cyan-500 text-white shadow-lg shadow-purple-600/25'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Social Clips ({filteredSubmissions.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('accounts');
              setAccountActivityFilter('ALL');
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'accounts'
                ? 'bg-gradient-to-r from-purple-600 to-cyan-500 text-white shadow-lg shadow-purple-600/25'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Clipper Accounts ({accounts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inactive')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'inactive'
                ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-lg shadow-amber-500/25'
                : 'text-amber-300/90 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            <UserX className="w-3.5 h-3.5" />
            <span>0 Reels Posted ({inactiveAccountsCount})</span>
          </button>
        </div>

        {activeTab === 'accounts' && (
          <div className="inline-flex items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setAccountActivityFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg font-mono font-semibold border cursor-pointer transition-colors ${
                accountActivityFilter === 'ALL'
                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                  : 'bg-white/[0.03] text-slate-400 border-white/10 hover:text-white'
              }`}
            >
              All ({accounts.length})
            </button>
            <button
              type="button"
              onClick={() => setAccountActivityFilter('POSTED')}
              className={`px-3 py-1.5 rounded-lg font-mono font-semibold border cursor-pointer transition-colors ${
                accountActivityFilter === 'POSTED'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-white/[0.03] text-slate-400 border-white/10 hover:text-white'
              }`}
            >
              Active ({activeAccountsCount})
            </button>
            <button
              type="button"
              onClick={() => setAccountActivityFilter('ZERO')}
              className={`px-3 py-1.5 rounded-lg font-mono font-semibold border cursor-pointer transition-colors ${
                accountActivityFilter === 'ZERO'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : 'bg-white/[0.03] text-slate-400 border-white/10 hover:text-white'
              }`}
            >
              0 Reels ({inactiveAccountsCount})
            </button>
          </div>
        )}
      </div>

      {/* Empty Unlocked State */}
      {!loading && campaigns.length === 0 ? (
        <div className="rounded-3xl bg-gradient-to-b from-[#0f1322]/90 via-[#0a0d18]/95 to-[#060810] border border-white/[0.08] py-16 px-6 text-center space-y-3 shadow-2xl">
          <Share2 className="w-8 h-8 text-purple-400 mx-auto opacity-50" />
          <div className="text-sm font-bold text-white font-display">No Unlocked Campaigns Yet</div>
          <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
            Unlock a registered campaign using its access code first to inspect clipper accounts, total reels, and verified views.
          </p>
          <div className="pt-2">
            <Link
              href="/dashboard/brand/campaigns"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-cyan-500 text-white text-xs font-bold"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Unlock Campaign with Code</span>
            </Link>
          </div>
        </div>
      ) : activeTab === 'clips' ? (
        /* TAB 1: SOCIAL CLIPS (Live + Pending, Excludes Rejected) */
        <div className="rounded-3xl bg-gradient-to-b from-[#0f1322]/90 via-[#0a0d18]/95 to-[#060810] border border-white/[0.08] overflow-hidden shadow-2xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-purple-200">
              <thead className="bg-[#0b0f1d] border-b border-white/[0.08] uppercase font-mono text-[10px] text-purple-400">
                <tr>
                  <th className="py-3.5 px-4">Clip Ref</th>
                  <th className="py-3.5 px-4">Campaign & Video Link</th>
                  <th className="py-3.5 px-4">Clipper Account</th>
                  <th className="py-3.5 px-4">Platform</th>
                  <th className="py-3.5 px-4">Verified Views</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-xs text-slate-400 font-mono">
                      Loading social clips...
                    </td>
                  </tr>
                ) : filteredSubmissions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-14 text-center text-xs text-slate-400">
                      No clips match your current filter.
                    </td>
                  </tr>
                ) : (
                  filteredSubmissions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-purple-950/20 transition-colors">
                      <td className="py-4 px-4 font-mono text-slate-400 text-[11px]">
                        {sub.submissionNumber}
                      </td>

                      <td className="py-4 px-4 space-y-1">
                        <div className="font-bold text-white text-xs">{sub.title}</div>
                        <div className="text-[11px] text-purple-400">{sub.campaign?.title}</div>
                        <a
                          href={sub.videoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-cyan-400 hover:underline inline-flex items-center gap-1 text-[11px] font-semibold pt-0.5"
                        >
                          <span>Watch Live Post</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </td>

                      <td className="py-4 px-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-purple-500/10 border border-purple-500/25 text-purple-300 font-mono font-bold text-[11px]">
                          <span>{sub.clipperAccount || '@creator'}</span>
                        </span>
                      </td>

                      <td className="py-4 px-4">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/[0.04] border border-white/10 text-slate-300">
                          {sub.platform}
                        </span>
                      </td>

                      <td className="py-4 px-4">
                        <div className="font-bold text-white text-sm font-mono">
                          {(sub.verifiedViews || sub.reportedViews || 0).toLocaleString()}
                        </div>
                        <div className="text-[10px] text-emerald-400 font-mono">
                          {sub.verifiedViews > 0 ? 'Verified Views' : 'Live Views'}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* TAB 2 & 3: CLIPPER ACCOUNTS ANALYTICS & ZERO-REEL ACCOUNTS */
        <div className="rounded-3xl bg-gradient-to-b from-[#0f1322]/90 via-[#0a0d18]/95 to-[#060810] border border-white/[0.08] overflow-hidden shadow-2xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-purple-200">
              <thead className="bg-[#0b0f1d] border-b border-white/[0.08] uppercase font-mono text-[10px] text-purple-400">
                <tr>
                  <th className="py-3.5 px-4">Clipper Account</th>
                  <th className="py-3.5 px-4">Platform</th>
                  <th className="py-3.5 px-4">Total Reels</th>
                  <th className="py-3.5 px-4">Total Views</th>
                  <th className="py-3.5 px-4">Avg Views / Reel</th>
                  <th className="py-3.5 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-xs text-slate-400 font-mono">
                      Loading clipper account analytics...
                    </td>
                  </tr>
                ) : filteredAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-14 text-center text-xs text-slate-400">
                      {activeTab === 'inactive'
                        ? 'Every tracked clipper account has posted at least 1 reel.'
                        : 'No clipper accounts match your current filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredAccounts.map((acc) => {
                    const isExpanded = Boolean(expandedAccountIds[acc.id]);
                    const isZero = acc.totalReels === 0;
                    return (
                      <React.Fragment key={acc.id}>
                        <tr className="hover:bg-purple-950/20 transition-colors">
                          <td className="py-4 px-4 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl font-mono font-bold text-[11px] border ${
                                  isZero
                                    ? 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                                    : 'bg-purple-500/10 border-purple-500/25 text-cyan-300'
                                }`}
                              >
                                {acc.handle}
                              </span>
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/[0.04] text-slate-400 border border-white/10">
                                {getSourceLabel(acc.accountSource)}
                              </span>
                            </div>
                            {acc.campaigns.length > 0 && (
                              <div className="text-[11px] text-purple-300/70">
                                {acc.campaigns.join(', ')}
                              </div>
                            )}
                          </td>

                          <td className="py-4 px-4">
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/[0.04] border border-white/10 text-slate-300">
                              {acc.platform}
                            </span>
                          </td>

                          <td className="py-4 px-4">
                            <span
                              className={`font-mono font-bold text-sm ${
                                isZero ? 'text-amber-300' : 'text-white'
                              }`}
                            >
                              {acc.totalReels} {acc.totalReels === 1 ? 'Reel' : 'Reels'}
                            </span>
                          </td>

                          <td className="py-4 px-4">
                            <div className="font-bold text-emerald-400 text-sm font-mono">
                              {acc.totalViews.toLocaleString()}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {isZero ? 'No Reels Posted' : 'Audited Views'}
                            </div>
                          </td>

                          <td className="py-4 px-4 font-mono text-slate-300">
                            {acc.avgViews.toLocaleString()}
                          </td>

                          <td className="py-4 px-4 text-right">
                            {acc.clips.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => toggleExpandAccount(acc.id)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/10 border border-white/10 text-cyan-300 text-[11px] font-semibold cursor-pointer"
                              >
                                <span>{isExpanded ? 'Hide Reels' : `View Reels (${acc.clips.length})`}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            ) : (
                              <span className="text-[11px] font-mono text-amber-300/80">
                                0 Reels Posted
                              </span>
                            )}
                          </td>
                        </tr>

                        {isExpanded && acc.clips.length > 0 && (
                          <tr className="bg-[#080b16]">
                            <td colSpan={6} className="px-6 py-4">
                              <div className="space-y-2">
                                <div className="text-[10px] font-mono uppercase tracking-wider text-purple-400 font-bold">
                                  Reels Posted by {acc.handle} ({acc.clips.length})
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                  {acc.clips.map((clip) => (
                                    <div
                                      key={clip.id}
                                      className="p-3 rounded-xl bg-[#0e1324] border border-white/[0.07] flex items-center justify-between gap-3"
                                    >
                                      <div className="min-w-0 space-y-0.5">
                                        <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                                          <span>{clip.submissionNumber}</span>
                                          <span>•</span>
                                          <span>{new Date(clip.submittedAt).toLocaleDateString()}</span>
                                        </div>
                                        <div className="text-xs font-semibold text-white truncate">
                                          {clip.title}
                                        </div>
                                        <a
                                          href={clip.videoUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:underline font-semibold"
                                        >
                                          <span>Open Reel</span>
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                      </div>
                                      <div className="text-right shrink-0">
                                        <div className="text-sm font-bold text-white font-mono">
                                          {clip.verifiedViews.toLocaleString()}
                                        </div>
                                        <div className="text-[10px] text-emerald-400 font-mono">Views</div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
