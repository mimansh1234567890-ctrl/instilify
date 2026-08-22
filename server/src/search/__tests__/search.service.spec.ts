import { SearchService } from '../search.service';
import { PrismaService } from '../../common/prisma.service';
import { Test } from '@nestjs/testing';

describe('SearchService', () => {
  let service: SearchService;
  let db: PrismaService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        SearchService,
        {
          provide: PrismaService,
          useValue: {
            user: { findMany: jest.fn().mockResolvedValue([]) },
            campaign: { findMany: jest.fn().mockResolvedValue([]) },
          }
        }
      ]
    }).compile();

    service = module.get(SearchService);
    db = module.get(PrismaService);
  });

  it('returns empty array if query is empty', async () => {
    const res = await service.searchGlobal('   ');
    expect(res).toEqual([]);
    expect(db.user.findMany).not.toHaveBeenCalled();
    expect(db.campaign.findMany).not.toHaveBeenCalled();
  });

  it('searches users and campaigns', async () => {
    (db.user.findMany as jest.Mock).mockResolvedValueOnce([
      { id: 'u1', name: 'Nike', handle: 'nike', role: 'BRAND' }
    ]);
    (db.campaign.findMany as jest.Mock).mockResolvedValueOnce([
      { id: 'c1', title: 'Summer Sale', status: 'ACTIVE', budget: 5000000n, brand: { name: 'Nike' } }
    ]);

    const res = await service.searchGlobal('Nike');
    expect(res).toHaveLength(2);
    expect(res).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'brand', title: 'Nike' }),
      expect.objectContaining({ type: 'campaign', title: 'Summer Sale' })
    ]));
  });

  it('filters by type', async () => {
    (db.user.findMany as jest.Mock).mockResolvedValueOnce([
      { id: 'u1', name: 'Priya', handle: 'priya', role: 'CREATOR' }
    ]);

    const res = await service.searchGlobal('Priya', 'creator');
    expect(db.campaign.findMany).not.toHaveBeenCalled();
    expect(res).toHaveLength(1);
    expect(res[0].type).toBe('creator');
  });
});
