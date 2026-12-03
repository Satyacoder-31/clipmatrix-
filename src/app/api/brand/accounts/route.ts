import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const IGNORED_HANDLES = new Set([
  '@creator',
  '@instagram_creator',
  '@unverified_creator',
  '@tiktok_creator',
]);

function normalizeHandle(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withAt = trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
  if (IGNORED_HANDLES.has(withAt.toLowerCase())) return null;
  return withAt;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const campaignId = searchParams.get('campaignId');
    const platformFilter = searchParams.get('platform');

    const user = await getCurrentUser('BRAND');
    if (!user || (user.role !== 'BRAND' && user.role !== 'ADMIN')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const accesses = await prisma.brandCampaignAccess.findMany({
      where: { brandId: user.id },
      select: { campaignId: true },
    });
    const unlockedIds = accesses.map((a) => a.campaignId);

    if (unlockedIds.length === 0) {
      return NextResponse.json({
        summary: {
          totalAccounts: 0,
          activeAccounts: 0,
          inactiveAccounts: 0,
          totalReels: 0,
          totalVerifiedViews: 0,
        },
        accounts: [],
      });
    }

    let targetCampaignIds = unlockedIds;
    if (campaignId && campaignId !== 'ALL') {
      if (!unlockedIds.includes(campaignId)) {
        return NextResponse.json({
          summary: {
            totalAccounts: 0,
            activeAccounts: 0,
            inactiveAccounts: 0,
            totalReels: 0,
            totalVerifiedViews: 0,
          },
          accounts: [],
        });
      }
      targetCampaignIds = [campaignId];
    }

    const [submissions, participations, connectedAccounts, clipperProfiles] = await Promise.all([
      prisma.submission.findMany({
        where: {
          campaignId: { in: targetCampaignIds },
          status: { not: 'REJECTED' },
          ...(platformFilter && platformFilter !== 'ALL' ? { platform: platformFilter } : {}),
        },
        orderBy: { submittedAt: 'desc' },
        include: {
          campaign: {
            select: { id: true, title: true },
          },
          clipper: {
            select: {
              id: true,
              clipperProfile: {
                select: {
                  instagramHandle: true,
                  youtubeHandle: true,
                  tiktokHandle: true,
                },
              },
              connectedAccounts: {
                select: {
                  platform: true,
                  handle: true,
                },
              },
            },
          },
        },
      }),
      prisma.campaignParticipation.findMany({
        where: {
          campaignId: { in: targetCampaignIds },
        },
        orderBy: { joinedAt: 'desc' },
        include: {
          campaign: {
            select: { id: true, title: true },
          },
          clipper: {
            select: {
              id: true,
              clipperProfile: {
                select: {
                  instagramHandle: true,
                  youtubeHandle: true,
                  tiktokHandle: true,
                },
              },
              connectedAccounts: {
                select: {
                  platform: true,
                  handle: true,
                  verified: true,
                  addedAt: true,
                },
              },
            },
          },
        },
      }),
      prisma.connectedAccount.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          userId: true,
          platform: true,
          handle: true,
          verified: true,
          addedAt: true,
        },
      }),
      prisma.clipperProfile.findMany({
        where: {
          OR: [
            { instagramHandle: { not: null } },
            { youtubeHandle: { not: null } },
            { tiktokHandle: { not: null } },
          ],
        },
        select: {
          userId: true,
          instagramHandle: true,
          youtubeHandle: true,
          tiktokHandle: true,
          createdAt: true,
        },
      }),
    ]);

    type AccountBucket = {
      id: string;
      handle: string;
      platform: string;
      totalReels: number;
      totalViews: number;
      hasPosted: boolean;
      verified: boolean;
      accountSource: 'POSTED_CLIPS' | 'CONNECTED_ACCOUNT' | 'PROFILE_HANDLE' | 'CAMPAIGN_PARTICIPANT';
      lastPostedAt: string | null;
      joinedAt: string | null;
      campaignsSet: Set<string>;
      clips: Array<{
        id: string;
        submissionNumber: string;
        title: string;
        videoUrl: string;
        platform: string;
        verifiedViews: number;
        submittedAt: string;
        campaignTitle: string;
      }>;
    };

    const accountMap = new Map<string, AccountBucket>();
    const postedUserIds = new Set<string>();
    const userHasNamedHandle = new Set<string>();

    // 1. Aggregate all non-rejected submissions by social account handle + platform
    for (const sub of submissions) {
      postedUserIds.add(sub.clipperId);
      const platformUpper = (sub.platform || 'INSTAGRAM').toUpperCase();
      const connForPlatform = sub.clipper?.connectedAccounts?.find(
        (a) => a.platform.toUpperCase() === platformUpper
      )?.handle;
      const profilePlatformHandle =
        platformUpper === 'YOUTUBE'
          ? sub.clipper?.clipperProfile?.youtubeHandle
          : platformUpper === 'TIKTOK'
          ? sub.clipper?.clipperProfile?.tiktokHandle
          : sub.clipper?.clipperProfile?.instagramHandle;

      const resolvedHandle =
        normalizeHandle(sub.postAccountHandle) ||
        normalizeHandle(connForPlatform) ||
        normalizeHandle(profilePlatformHandle) ||
        `@clipper_${sub.id.slice(-4)}`;

      const key = `${platformUpper}::${resolvedHandle.toLowerCase()}`;
      let bucket = accountMap.get(key);
      if (!bucket) {
        bucket = {
          id: key,
          handle: resolvedHandle,
          platform: platformUpper,
          totalReels: 0,
          totalViews: 0,
          hasPosted: true,
          verified: true,
          accountSource: 'POSTED_CLIPS',
          lastPostedAt: sub.submittedAt.toISOString(),
          joinedAt: null,
          campaignsSet: new Set<string>(),
          clips: [],
        };
        accountMap.set(key, bucket);
      }

      bucket.totalReels += 1;
      bucket.totalViews += sub.verifiedViews || 0;
      if (sub.campaign?.title) {
        bucket.campaignsSet.add(sub.campaign.title);
      }
      if (!bucket.lastPostedAt || sub.submittedAt.toISOString() > bucket.lastPostedAt) {
        bucket.lastPostedAt = sub.submittedAt.toISOString();
      }
      bucket.clips.push({
        id: sub.id,
        submissionNumber: sub.submissionNumber,
        title: sub.title,
        videoUrl: sub.videoUrl,
        platform: platformUpper,
        verifiedViews: sub.verifiedViews || 0,
        submittedAt: sub.submittedAt.toISOString(),
        campaignTitle: sub.campaign?.title || '',
      });
    }

    // Track campaign memberships per user so zero-reel connected accounts carry campaign context
    const userCampaignsMap = new Map<string, { titles: Set<string>; joinedAt: string }>();
    for (const pt of participations) {
      const existing = userCampaignsMap.get(pt.clipperId) || {
        titles: new Set<string>(),
        joinedAt: pt.joinedAt.toISOString(),
      };
      if (pt.campaign?.title) existing.titles.add(pt.campaign.title);
      userCampaignsMap.set(pt.clipperId, existing);
    }

    // 2. Include ConnectedAccount social handles (accounts with 0 reels posted appear with 0 reels / 0 views)
    for (const acc of connectedAccounts) {
      const platformUpper = (acc.platform || 'INSTAGRAM').toUpperCase();
      if (platformFilter && platformFilter !== 'ALL' && platformUpper !== platformFilter) {
        continue;
      }
      const handle = normalizeHandle(acc.handle);
      if (!handle) continue;
      userHasNamedHandle.add(acc.userId);

      const key = `${platformUpper}::${handle.toLowerCase()}`;
      if (!accountMap.has(key)) {
        const userCamp = userCampaignsMap.get(acc.userId);
        accountMap.set(key, {
          id: key,
          handle,
          platform: platformUpper,
          totalReels: 0,
          totalViews: 0,
          hasPosted: false,
          verified: acc.verified,
          accountSource: 'CONNECTED_ACCOUNT',
          lastPostedAt: null,
          joinedAt: (acc.addedAt || new Date()).toISOString(),
          campaignsSet: new Set<string>(userCamp ? Array.from(userCamp.titles) : []),
          clips: [],
        });
      }
    }

    // 3. Include explicit non-empty ClipperProfile social handles not yet in map
    for (const cp of clipperProfiles) {
      const candidates: Array<{ platform: string; handle: string | null }> = [
        { platform: 'INSTAGRAM', handle: cp.instagramHandle },
        { platform: 'YOUTUBE', handle: cp.youtubeHandle },
        { platform: 'TIKTOK', handle: cp.tiktokHandle },
      ];
      for (const c of candidates) {
        if (platformFilter && platformFilter !== 'ALL' && c.platform !== platformFilter) {
          continue;
        }
        const handle = normalizeHandle(c.handle);
        if (!handle) continue;
        userHasNamedHandle.add(cp.userId);

        const key = `${c.platform}::${handle.toLowerCase()}`;
        if (!accountMap.has(key)) {
          const userCamp = userCampaignsMap.get(cp.userId);
          accountMap.set(key, {
            id: key,
            handle,
            platform: c.platform,
            totalReels: 0,
            totalViews: 0,
            hasPosted: false,
            verified: true,
            accountSource: 'PROFILE_HANDLE',
            lastPostedAt: null,
            joinedAt: cp.createdAt.toISOString(),
            campaignsSet: new Set<string>(userCamp ? Array.from(userCamp.titles) : []),
            clips: [],
          });
        }
      }
    }

    // 4. Include joined campaign participants who haven't posted any non-rejected reels and haven't linked a social handle yet
    if (!platformFilter || platformFilter === 'ALL') {
      for (const pt of participations) {
        if (postedUserIds.has(pt.clipperId) || userHasNamedHandle.has(pt.clipperId)) {
          continue;
        }
        const key = `PARTICIPANT::${pt.clipperId}`;
        if (!accountMap.has(key)) {
          accountMap.set(key, {
            id: key,
            handle: `Unlinked Creator #${pt.clipperId.slice(-4).toUpperCase()}`,
            platform: 'UNLINKED',
            totalReels: 0,
            totalViews: 0,
            hasPosted: false,
            verified: false,
            accountSource: 'CAMPAIGN_PARTICIPANT',
            lastPostedAt: null,
            joinedAt: pt.joinedAt.toISOString(),
            campaignsSet: new Set<string>(pt.campaign?.title ? [pt.campaign.title] : []),
            clips: [],
          });
        } else if (pt.campaign?.title) {
          accountMap.get(key)!.campaignsSet.add(pt.campaign.title);
        }
      }
    }

    const accounts = Array.from(accountMap.values())
      .map((item) => ({
        id: item.id,
        handle: item.handle,
        platform: item.platform,
        totalReels: item.totalReels,
        totalViews: item.totalViews,
        avgViews: item.totalReels > 0 ? Math.round(item.totalViews / item.totalReels) : 0,
        hasPosted: item.hasPosted,
        verified: item.verified,
        accountSource: item.accountSource,
        lastPostedAt: item.lastPostedAt,
        joinedAt: item.joinedAt,
        campaigns: Array.from(item.campaignsSet),
        clips: item.clips,
      }))
      .sort((a, b) => {
        if (a.hasPosted !== b.hasPosted) return a.hasPosted ? -1 : 1;
        if (b.totalViews !== a.totalViews) return b.totalViews - a.totalViews;
        if (b.totalReels !== a.totalReels) return b.totalReels - a.totalReels;
        return a.handle.localeCompare(b.handle);
      });

    const activeAccounts = accounts.filter((a) => a.totalReels > 0);
    const inactiveAccounts = accounts.filter((a) => a.totalReels === 0);

    return NextResponse.json({
      summary: {
        totalAccounts: accounts.length,
        activeAccounts: activeAccounts.length,
        inactiveAccounts: inactiveAccounts.length,
        totalReels: submissions.length,
        totalVerifiedViews: submissions.reduce((sum, s) => sum + (s.verifiedViews || 0), 0),
      },
      accounts,
    });
  } catch (error) {
    console.error('Failed to fetch brand clipper accounts analytics:', error);
    return NextResponse.json({ error: 'Failed to load clipper accounts analytics' }, { status: 500 });
  }
}
