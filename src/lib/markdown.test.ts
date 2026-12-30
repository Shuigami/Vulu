import { describe, expect, it } from 'vitest';
import { withoutMarkdown } from './markdown';

describe('synopses written in Markdown (Open Library)', () => {
	it('drops the marks, keeps the text', () => {
		expect(withoutMarkdown('*Le Petit Prince* est une **œuvre** de _langue_ française.')).toBe(
			'Le Petit Prince est une œuvre de langue française.'
		);
		expect(
			withoutMarkdown('See [Dune](https://openlibrary.org/x) and [this][1].\n\n  [1]: https://a.b')
		).toBe('See Dune and this.');
		expect(withoutMarkdown('# Title\n> A quote')).toBe('Title\nA quote');
	});

	it('leaves out the links Open Library adds under a rule', () => {
		expect(
			withoutMarkdown('A story.\n\n----------\nAlso contained in:\n- [Omnibus](/works/1)')
		).toBe('A story.');
	});

	it('leaves ordinary text alone', () => {
		const text = 'Rated 5 * 3 = 15, snake_case_name, a * lonely star [sic] — and – dashes';
		expect(withoutMarkdown(text)).toBe(text);
	});
});
