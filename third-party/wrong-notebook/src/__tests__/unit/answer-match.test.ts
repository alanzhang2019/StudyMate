import { describe, expect, it } from 'vitest';
import { matchOne } from '@/lib/answer-match';

describe('answer-match 批次510：英文斜杠可选答案', () => {
    it('完整句写出 house + small town，对 In a house / In a small town', () => {
        expect(matchOne('live in a house in a small town', 'In a house / In a small town')).toBe(true);
    });

    it('完整句写出 flat + city，对 In a flat / In a city', () => {
        expect(matchOne('Amy lives in a flat in a city.', 'In a flat / In a city.')).toBe(true);
    });

    it('命中任一候选即可，且 or 写法同样放行', () => {
        expect(matchOne('She lives in a flat.', 'In a flat or In a city')).toBe(true);
        expect(matchOne('in a city', 'In a flat / In a city')).toBe(true);
    });

    it('写错地点或不在候选里时不放行', () => {
        expect(matchOne('in a boat', 'In a flat / In a city')).toBe(false);
        expect(matchOne('in a big city', 'In a flat / In a city')).toBe(false);
        expect(matchOne('on a farm', 'In a house / In a small town')).toBe(false);
    });

    it('不把分数/日期当英文候选，也不破坏坐标判分', () => {
        expect(matchOne('2', '1/2')).toBe(false);
        expect(matchOne('(4,2)', '(2,4)')).toBe(false);
        expect(matchOne('4', '(4,2)')).toBe(false);
        expect(matchOne('P(4,2)', '(4,2)')).toBe(true);
    });

    it('原有数值等价仍成立', () => {
        expect(matchOne('0.5', '1/2')).toBe(true);
        expect(matchOne('130元', '260-130=130')).toBe(true);
    });
});
