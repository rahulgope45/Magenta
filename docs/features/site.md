# Landing page

**Goal:** Say in one page what Magenta is, what it does and where it runs, and look like a design tool made it.

## Works now
- `site/index.html`: one page without a build step. Open the file in a browser to see it.
- It was designed in Magenta first, as the design "Magenta Landing", with a desktop and a phone version. The page is smaller and wider than that design, with the video next to the text. The colors in its CSS have the names of that design's tokens.
- `site/designs.mp4` shows 29 designs that Claude Code drew. The button under it stops it, and it does not start by itself for people who asked their system for less motion.
- `.github/workflows/pages.yml` puts `site/` on GitHub Pages when a change to it reaches `main`.
- `scripts/site.test.ts` checks that every file the page uses is there, that the pictures and fonts come from `site/`, and that the command for Claude Code is the one in the README.

## To do
- Turn on Pages once: Settings, Pages, and "GitHub Actions" as the source. The address is then https://rahulgope45.github.io/Magenta/.
- Publish a release with the packages in it. The download links go to the latest one.

## Notes
- **Each design stays for half a second.** Do not go below 0.4: three changes a second or more can harm people who are sensitive to flashes.
- The room around each design has the page's plum in the video itself, so the video has no visible edge there.
- The sizes of the packages are written in the page. Look at them again with a new version.
- `site/share.png` is what other sites show for a link to the page: its top, at 1200 by 630.
- The page must name only systems and agents that work. The table in the README says which were tried.
