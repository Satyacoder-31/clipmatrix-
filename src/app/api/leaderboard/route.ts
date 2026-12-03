import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCappedSubNetReward, getClipperTier } from '@/lib/rewards';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    // Fetch all clippers with their accepted (approved/verified/paid) video submissions
    const clippers = await prisma.user.findMany({
      where: { role: 'CLIPPER' },
      select: {
        id: true,
        name: true,
        avatar: true,
        clipperProfile: {
          select: {
            instagramHandle: true,
            youtubeHandle: true,
            tiktokHandle: true,
            level: true,
            rating: true,
          },
        },
        submissions: {
          where: {
            status: { in: ['APPROVED', 'VIEWS_VERIFIED', 'PAID'] },
          },
          select: {
            verifiedViews: true,
            reportedViews: true,
            rewardEarned: true,
            postAccountHandle: true,
            campaign: {
              select: {
                cpmRate: true,
                rewardModel: true,
              },
            },
          },
        },
      },
    });

    // Aggregate stats per clipper from accepted videos
    const ranked = clippers
      .map((c) => {
        const totalViews = c.submissions.reduce(
          (sum, s) => sum + (s.verifiedViews || s.reportedViews || 0),
          0
        );
        const totalEarned = Number(
          c.submissions.reduce((sum, s) => sum + getCappedSubNetReward(s), 0).toFixed(2)
        );
        const postHandles = Array.from(
          new Set(
            c.submissions
              .map((s) => s.postAccountHandle?.trim())
              .filter((h): h is string => Boolean(h && h !== '@creator'))
          )
        );
        const handle =
          postHandles[0] ||
          c.clipperProfile?.instagramHandle ||
          c.clipperProfile?.youtubeHandle ||
          c.clipperProfile?.tiktokHandle ||
          `@${c.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

        return {
          id: c.id,
          name: c.name,
          handle,
          handles: postHandles,
          tier: getClipperTier(totalViews).label,
          views: totalViews,
          earned: totalEarned,
          rating: c.clipperProfile?.rating || 4.9,
          clips: c.submissions.length,
          avatar:
            c.avatar ||
            'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150',
        };
      })
      .filter((c) => c.views > 0 || c.clips > 0)
      .sort((a, b) => {
        if (b.views !== a.views) return b.views - a.views;
        if (b.clips !== a.clips) return b.clips - a.clips;
        return b.earned - a.earned;
      })
      .map((c, idx) => ({
        ...c,
        rank: idx + 1,
      }));

    return NextResponse.json({
      summary: {
        totalClippers: ranked.length,
        totalAcceptedViews: ranked.reduce((sum, c) => sum + c.views, 0),
        totalAcceptedClips: ranked.reduce((sum, c) => sum + c.clips, 0),
      },
      clippers: ranked,
    });
  } catch (error) {
    console.error('Failed to fetch leaderboard:', error);
    return NextResponse.json({ clippers: [] });
  }
}
