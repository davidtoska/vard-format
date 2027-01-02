# Releasing a version

vard-format and [vard-spec](https://github.com/davidtoska/vard-spec) always have the same version, and are released together: this one first, since vard-spec builds on it. If only one of them has changed, the other gets the new number too, and its changelog says so. The largest change in either of them decides the number.

All work happens on `main`. Every release has a git tag, and both repositories are tagged in the same go. Never leave a version tagged in only one of them. What the numbers mean is in [chapter 6](../spec/6-versioning.md).

1. Set the version in `package.json`, and the date in `CHANGELOG.md`.
2. Run `npm test`. If the lock has changed, check that it was meant to.
3. Push to `main`, and wait for CI to pass.
4. Tag that commit, and push the tag:

   ```sh
   git tag -a v0.5.0 -m "vard-format 0.5.0"
   git push origin v0.5.0
   ```

5. Release and tag the same version of vard-spec right away, as described [there](https://github.com/davidtoska/vard-spec/blob/main/docs/releasing.md).
6. To publish on npm, do it from the tag, so that npm and GitHub have the same files:

   ```sh
   git checkout v0.5.0
   npm publish
   ```

   A version such as `1.0.0-rc.1` is published with `npm publish --tag next`.

**A tag is never moved or deleted**, and a published version is never replaced. Others build on them. A mistake is fixed in a new version.
