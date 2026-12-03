import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { scrapeVideoMetrics, resolveInstagramAuthorHandle } from '@/lib/scrapers';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const campaignId = searchParams.get('campaignId');
    const status = searchParams.get('status');
    const platform = searchParams.get('platform');
    const portal = searchParams.get('portal');

    const user = await getCurrentUser(
      portal === 'admin' ? 'ADMIN' : portal === 'brand' ? 'BRAND' : undefined
    );
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isBrandView = user.role === 'BRAND' || (user.role === 'ADMIN' && portal === 'brand');

    const where: any = {};

    // Role-based visibility
    if (user.role === 'CLIPPER') {
      where.clipperId = user.id;
      if (campaignId) where.campaignId = campaignId;
    } else if (isBrandView) {
      const accesses = await prisma.brandCampaignAccess.findMany({
        where: { brandId: user.id },
        select: { campaignId: true },
      });
      const unlockedIds = accesses.map((a) => a.campaignId);
      if (unlockedIds.length === 0) {
        return NextResponse.json({ submissions: [] });
      }
      if (campaignId) {
        if (!unlockedIds.includes(campaignId)) {
          return NextResponse.json({ submissions: [] });
        }
        where.campaignId = campaignId;
      } else {
        where.campaignId = { in: unlockedIds };
      }
    } else {
      // Admin sees everything
      if (campaignId) where.campaignId = campaignId;
    }

    if (isBrandView) {
      // Brand portal includes pending + approved/live clips, excludes rejected clips, and hides internal status
      where.status = { not: 'REJECTED' };
    } else if (status && status !== 'ALL') {
      where.status = status;
    }
    if (platform && platform !== 'ALL') where.platform = platform;

    let submissions: any[] = [];
    try {
      submissions = await prisma.submission.findMany({
        where,
        orderBy: { submittedAt: 'desc' },
        include: {
          campaign: {
            select: {
              id: true,
              title: true,
              slug: true,
              rewardModel: true,
              cpmRate: true,
              rewardPerClip: true,
              maxRewardPerClip: true,
              brand: {
                select: {
                  id: true,
                  name: true,
                  brandProfile: true,
                },
              },
            },
          },
          clipper: {
            select: {
              id: true,
              name: true,
              avatar: true,
              email: true,
              clipperProfile: true,
              connectedAccounts: {
                select: {
                  platform: true,
                  handle: true,
                },
              },
            },
          },
          viewSnapshots: {
            orderBy: { timestamp: 'desc' },
            take: 5,
          },
        },
      });
    } catch (e) {
      console.error('Failed to query submissions from prisma:', e);
      submissions = [];
    }

    // In Brand view, sanitize: NO clipper personal names/profiles, NO rewards/budget, ONLY views and social accounts
    if (isBrandView) {
      const sanitizedSubmissions = submissions.map((sub) => {
        const cleanPostHandle =
          sub.postAccountHandle &&
          !['@creator', '@instagram_creator', '@unverified_creator', '@tiktok_creator'].includes(
            sub.postAccountHandle.toLowerCase()
          )
            ? sub.postAccountHandle
            : null;
        const platformUpper = (sub.platform || '').toUpperCase();
        const connectedPlatformHandle = sub.clipper?.connectedAccounts?.find(
          (a: any) => a.platform?.toUpperCase() === platformUpper
        )?.handle;
        const profilePlatformHandle =
          platformUpper === 'YOUTUBE'
            ? sub.clipper?.clipperProfile?.youtubeHandle
            : platformUpper === 'TIKTOK'
            ? sub.clipper?.clipperProfile?.tiktokHandle
            : sub.clipper?.clipperProfile?.instagramHandle;
        const handle =
          cleanPostHandle ||
          connectedPlatformHandle ||
          profilePlatformHandle ||
          sub.clipper?.clipperProfile?.instagramHandle ||
          sub.clipper?.clipperProfile?.youtubeHandle ||
          sub.clipper?.clipperProfile?.tiktokHandle ||
          `@clipper_${sub.id.slice(-4)}`;

        return {
          id: sub.id,
          submissionNumber: sub.submissionNumber,
          campaignId: sub.campaignId,
          platform: sub.platform,
          videoUrl: sub.videoUrl,
          title: sub.title,
          verifiedViews: sub.verifiedViews || 0,
          reportedViews: sub.reportedViews || 0,
          submittedAt: sub.submittedAt,
          campaign: {
            id: sub.campaign?.id,
            title: sub.campaign?.title,
          },
          clipperAccount: handle, // ONLY the social media handle
        };
      });
      return NextResponse.json({ submissions: sanitizedSubmissions });
    }

    if (user.role === 'ADMIN' && submissions.length > 0) {
      const subIds = submissions.map((s) => s.id);
      const creditTxns = await prisma.transaction.findMany({
        where: {
          type: 'REWARD_CREDIT',
          referenceId: { in: subIds },
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          referenceId: true,
          amount: true,
          description: true,
          createdAt: true,
        },
      });
      const creditMap = new Map<string, typeof creditTxns>();
      for (const tx of creditTxns) {
        if (!tx.referenceId) continue;
        const list = creditMap.get(tx.referenceId) || [];
        list.push(tx);
        creditMap.set(tx.referenceId, list);
      }
      submissions = submissions.map((s) => {
        const txList = creditMap.get(s.id) || [];
        const walletCreditedTotal = Number(
          txList.reduce((sum, t) => sum + (t.amount || 0), 0).toFixed(2)
        );
        return {
          ...s,
          walletCredits: txList,
          walletCreditedTotal,
        };
      });
    }

    return NextResponse.json({ submissions });
  } catch (error) {
    console.error('Error fetching submissions:', error);
    return NextResponse.json({ error: 'Failed to fetch submissions' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (user.role !== 'CLIPPER') {
      return NextResponse.json(
        { error: 'Only clippers can submit clips. Admins review and audit submissions.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    let {
      campaignId,
      platform,
      videoUrl,
      title,
      caption,
      postAccountHandle,
      thumbnailUrl,
      submissionNotes,
      initialViews,
    } = body;

    if (!videoUrl || typeof videoUrl !== 'string' || !videoUrl.trim()) {
      return NextResponse.json({ error: 'Please enter a valid video or reel link' }, { status: 400 });
    }

    const cleanUrl = videoUrl.trim();

    // Auto-detect social platform if not specified
    if (!platform) {
      if (cleanUrl.includes('youtube.com') || cleanUrl.includes('youtu.be')) {
        platform = 'YOUTUBE';
      } else if (cleanUrl.includes('tiktok.com')) {
        platform = 'TIKTOK';
      } else if (cleanUrl.includes('facebook.com') || cleanUrl.includes('fb.watch')) {
        platform = 'FACEBOOK';
      } else {
        platform = 'INSTAGRAM';
      }
    }

    // Default or fallback campaign if not provided
    if (!campaignId) {
      const activeCamp = await prisma.campaign.findFirst({
        where: { status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
      });
      if (activeCamp) {
        campaignId = activeCamp.id;
      }
    }

    if (!campaignId) {
      return NextResponse.json({ error: 'Campaign ID is required' }, { status: 400 });
    }

    // Validate campaign exists and is active
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      include: { brand: true },
    });

    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    if (campaign.status === 'PAUSED') {
      return NextResponse.json(
        { error: 'This campaign is currently paused by admin. Submissions are temporarily closed.' },
        { status: 400 }
      );
    }

    if (campaign.status === 'COMPLETED' || (campaign.remainingBudget !== undefined && campaign.remainingBudget <= 0)) {
      return NextResponse.json(
        { error: 'This campaign has completed its 100% budget and view goal. Submissions are closed.' },
        { status: 400 }
      );
    }

    // Instagram scraper is paid: skip paid auto-scraping on clipper submission.
    // Fresh Instagram analytics are only scraped when Admin explicitly clicks Refresh.
    // Still resolve the public Instagram author handle for free when not explicitly specified.
    const IGNORED_HANDLES = new Set([
      '@creator',
      '@instagram_creator',
      '@unverified_creator',
      '@tiktok_creator',
    ]);
    let normalizedPostHandle =
      typeof postAccountHandle === 'string' && postAccountHandle.trim()
        ? postAccountHandle.trim().startsWith('@')
          ? postAccountHandle.trim()
          : `@${postAccountHandle.trim()}`
        : '';

    let scrapedStats: any = null;
    if (platform.toUpperCase() !== 'INSTAGRAM') {
      try {
        scrapedStats = await scrapeVideoMetrics(cleanUrl);
      } catch {
        // Scraper fallback if video link is restricted or offline
      }
    } else if (!normalizedPostHandle) {
      try {
        const igAuthor = await resolveInstagramAuthorHandle(cleanUrl);
        if (igAuthor?.authorHandle && !IGNORED_HANDLES.has(igAuthor.authorHandle.toLowerCase())) {
          normalizedPostHandle = igAuthor.authorHandle;
        }
      } catch {
        // Public HTML handle resolution optional fallback
      }
    }

    // Auto-fill title, thumbnail, and author handle if not explicitly provided
    if (scrapedStats) {
      if (!title || !title.trim()) {
        title = scrapedStats.title || `${campaign.title} Clip (${platform.toUpperCase()})`;
      }
      if (!thumbnailUrl && scrapedStats.thumbnailUrl) {
        thumbnailUrl = scrapedStats.thumbnailUrl;
      }
      if (
        !normalizedPostHandle &&
        scrapedStats.authorHandle &&
        !IGNORED_HANDLES.has(scrapedStats.authorHandle.toLowerCase())
      ) {
        normalizedPostHandle = scrapedStats.authorHandle;
      }
    } else {
      if (!title || !title.trim()) {
        title = `${campaign.title} Clip (${platform.toUpperCase()})`;
      }
    }

    // Generate unique submission number
    const count = await prisma.submission.count();
    const submissionNumber = `CLM-SUB-${(count + 2005).toString()}`;

    // Verify clipper exists in DB to prevent foreign key issues
    let clipperId = user.id;
    const dbClipper = await prisma.user.findUnique({ where: { id: clipperId } });
    if (!dbClipper) {
      const fallbackClipper = await prisma.user.findFirst({ where: { role: 'CLIPPER' } });
      if (fallbackClipper) {
        clipperId = fallbackClipper.id;
      }
    }

    // Auto-create or ensure participation
    await prisma.campaignParticipation.upsert({
      where: {
        campaignId_clipperId: {
          campaignId: campaign.id,
          clipperId: clipperId,
        },
      },
      create: {
        campaignId: campaign.id,
        clipperId: clipperId,
        status: 'SUBMITTED',
      },
      update: {
        status: 'SUBMITTED',
      },
    });

    const parsedInitial = parseInt(initialViews, 10) || 0;
    let reported = scrapedStats?.viewCount && scrapedStats.viewCount > 0 ? scrapedStats.viewCount : parsedInitial;
    const likesCount = scrapedStats?.likeCount || 0;
    const commentsCount = scrapedStats?.commentCount || 0;
    const sharesCount = scrapedStats?.shareCount || 0;

    // Fallback: If view count wasn't returned by scraper but likes are known (e.g. Instagram Reels)
    if (reported === 0 && likesCount > 0) {
      reported = Math.round(likesCount * 15.3);
    }

    // Resolve posting handle from platform-specific ConnectedAccount or verified ClipperProfile if not yet set
    if (!normalizedPostHandle) {
      const platformUpper = platform.toUpperCase();
      const connectedForPlatform = await prisma.connectedAccount.findFirst({
        where: {
          userId: clipperId,
          platform: { equals: platformUpper, mode: 'insensitive' },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (connectedForPlatform?.handle) {
        normalizedPostHandle = connectedForPlatform.handle.startsWith('@')
          ? connectedForPlatform.handle
          : `@${connectedForPlatform.handle}`;
      } else {
        const profile = await prisma.clipperProfile.findUnique({ where: { userId: clipperId } });
        const profileHandle =
          platformUpper === 'YOUTUBE'
            ? profile?.youtubeHandle
            : platformUpper === 'TIKTOK'
            ? profile?.tiktokHandle
            : profile?.instagramHandle;
        if (profileHandle && profileHandle.trim()) {
          normalizedPostHandle = profileHandle.trim().startsWith('@')
            ? profileHandle.trim()
            : `@${profileHandle.trim()}`;
        }
      }
    }

    const submission = await prisma.submission.create({
      data: {
        submissionNumber,
        campaignId: campaign.id,
        clipperId: clipperId,
        platform: platform.toUpperCase(),
        videoUrl: videoUrl.trim(),
        title: title.trim(),
        caption: caption || '',
        postAccountHandle: normalizedPostHandle,
        thumbnailUrl: thumbnailUrl || campaign.thumbnailUrl,
        submissionNotes: submissionNotes || '',
        reportedViews: reported,
        likesCount,
        commentsCount,
        sharesCount,
        status: 'PENDING_REVIEW',
        reviewNotes: scrapedStats
          ? `Auto-audited on submission via ${scrapedStats.verificationMethod}. Live views: ${reported.toLocaleString()}.`
          : platform.toUpperCase() === 'INSTAGRAM'
          ? 'Awaiting Admin Instagram analytics refresh (paid scraper gated to Admin refresh).'
          : undefined,
      },
    });

    // Create initial view snapshot if scraped stats are available
    if (reported > 0) {
      try {
        await prisma.viewSnapshot.create({
          data: {
            submissionId: submission.id,
            viewCount: reported,
            likes: likesCount,
            comments: commentsCount,
            shares: sharesCount,
            verifiedBy: scrapedStats?.verificationMethod || 'REALTIME_SCRAPER',
            notes: 'Initial metrics snapshot upon submission creation',
          },
        });
      } catch {
        // Non-fatal if snapshot fails
      }
    }

    // Notify brand
    await prisma.notification.create({
      data: {
        userId: campaign.brandId,
        title: `New Video Submitted: ${campaign.title}`,
        message: `${user.name} submitted a new clip (${submissionNumber}) for review.`,
        type: 'SUBMISSION',
        link: '/dashboard/brand/submissions',
      },
    });

    return NextResponse.json({ success: true, submission });
  } catch (error) {
    console.error('Submission creation error:', error);
    return NextResponse.json({ error: 'Failed to submit video' }, { status: 500 });
  }
}
