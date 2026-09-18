import { Injectable } from '@nestjs/common';
import { rupees } from '../common/money';
import { PrismaService } from '../common/prisma.service';

export interface SearchResult {
  id: string;
  type: 'creator' | 'brand' | 'campaign' | 'contract';
  title: string;
  subtitle: string;
}

@Injectable()
export class SearchService {
  constructor(private db: PrismaService) {}

  async searchGlobal(query: string, filter?: string): Promise<SearchResult[]> {
    if (!query || query.trim().length === 0) return [];
    const q = query.trim().toLowerCase();
    
    const results: SearchResult[] = [];

    // Search Users (Creators & Brands)
    if (!filter || filter === 'all' || filter === 'creator' || filter === 'brand') {
      const users = await this.db.user.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { handle: { contains: q, mode: 'insensitive' } },
          ]
        },
        take: 10,
        select: { id: true, name: true, handle: true, role: true }
      });

      for (const u of users) {
        if (filter && filter !== 'all' && filter !== u.role.toLowerCase()) continue;
        results.push({
          id: u.id,
          type: u.role === 'CREATOR' ? 'creator' : 'brand',
          title: u.name,
          subtitle: `@${u.handle} · ${u.role === 'CREATOR' ? 'Creator' : 'Brand'}`,
        });
      }
    }

    // Search Campaigns
    if (!filter || filter === 'all' || filter === 'campaign') {
      const campaigns = await this.db.campaign.findMany({
        where: {
          title: { contains: q, mode: 'insensitive' }
        },
        take: 10,
        include: { brand: true }
      });

      for (const c of campaigns) {
        results.push({
          id: c.id,
          type: 'campaign',
          title: c.title,
          // `rupees` groups the Indian way; a bare `toLocaleString()` groups
          // in whatever locale the server happens to run in.
          subtitle: `${c.brand.name} · ${c.status} · ${rupees(c.budgetTotal)}`,
        });
      }
    }

    // Sort to mix results and limit
    return results.sort((a, b) => a.title.localeCompare(b.title)).slice(0, 20);
  }
}
