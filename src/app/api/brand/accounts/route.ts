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

    // Strictly scoped ONLY to submissions & participations within this Brand's unlocked campaign(s)
    const [submissions, participations] = await Promise.all([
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

    // 1. Aggregate non-rejected submissions posted in this brand's unlocked campaign(s)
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

      const clipViews = sub.verifiedViews || sub.reportedViews || 0;
      bucket.totalReels += 1;
      bucket.totalViews += clipViews;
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
        verifiedViews: clipViews,
        submittedAt: sub.submittedAt.toISOString(),
        campaignTitle: sub.campaign?.title || '',
      });
    }

    // 2. Include ONLY clippers who joined this brand's unlocked campaign(s) and have 0 non-rejected reels
    for (const pt of participations) {
      if (postedUserIds.has(pt.clipperId)) {
        continue;
      }

      const campTitle = pt.campaign?.title;
      const linkedAccounts: Array<{
        platform: string;
        handle: string;
        verified: boolean;
        source: 'CONNECTED_ACCOUNT' | 'PROFILE_HANDLE';
        addedAt?: Date;
      }> = [];

      for (const acc of pt.clipper?.connectedAccounts || []) {
        const handle = normalizeHandle(acc.handle);
        if (handle) {
          linkedAccounts.push({
            platform: (acc.platform || 'INSTAGRAM').toUpperCase(),
            handle,
            verified: acc.verified,
            source: 'CONNECTED_ACCOUNT',
            addedAt: acc.addedAt,
          });
        }
      }

      const cp = pt.clipper?.clipperProfile;
      const profileCandidates = [
        { platform: 'INSTAGRAM', handle: cp?.instagramHandle },
        { platform: 'YOUTUBE', handle: cp?.youtubeHandle },
        { platform: 'TIKTOK', handle: cp?.tiktokHandle },
      ];
      for (const pc of profileCandidates) {
        const handle = normalizeHandle(pc.handle);
        if (handle) {
          linkedAccounts.push({
            platform: pc.platform,
            handle,
            verified: true,
            source: 'PROFILE_HANDLE',
          });
        }
      }

      if (linkedAccounts.length > 0) {
        for (const la of linkedAccounts) {
          if (platformFilter && platformFilter !== 'ALL' && la.platform !== platformFilter) {
            continue;
          }
          const key = `${la.platform}::${la.handle.toLowerCase()}`;
          if (!accountMap.has(key)) {
            accountMap.set(key, {
              id: key,
              handle: la.handle,
              platform: la.platform,
              totalReels: 0,
              totalViews: 0,
              hasPosted: false,
              verified: la.verified,
              accountSource: la.source,
              lastPostedAt: null,
              joinedAt: (la.addedAt || pt.joinedAt).toISOString(),
              campaignsSet: new Set<string>(campTitle ? [campTitle] : []),
              clips: [],
            });
          } else if (campTitle) {
            accountMap.get(key)!.campaignsSet.add(campTitle);
          }
        }
      } else if (!platformFilter || platformFilter === 'ALL') {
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
            campaignsSet: new Set<string>(campTitle ? [campTitle] : []),
            clips: [],
          });
        } else if (campTitle) {
          accountMap.get(key)!.campaignsSet.add(campTitle);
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
        totalVerifiedViews: submissions.reduce(
          (sum, s) => sum + (s.verifiedViews || s.reportedViews || 0),
          0
        ),
      },
      accounts,
    });
  } catch (error) {
    console.error('Failed to fetch brand clipper accounts analytics:', error);
    return NextResponse.json({ error: 'Failed to load clipper accounts analytics' }, { status: 500 });
  }
}
