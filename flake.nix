{
  description = "layout-probe: check layout by querying rendered DOM geometry";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = { self, nixpkgs }:
    let
      # Playwright's Nix browser bundle is Linux-only; on macOS set
      # LAYOUT_PROBE_CHROMIUM to a local Chrome instead.
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAll = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in {
      devShells = forAll (pkgs:
        let
          # only the headless shell: no full Chromium, Firefox, WebKit or ffmpeg
          browsers = pkgs.playwright-driver.browsers.override {
            withChromium = false;
            withFirefox = false;
            withWebkit = false;
            withFfmpeg = false;
            withChromiumHeadlessShell = true;
          };
        in {
          default = pkgs.mkShell {
            packages = [ pkgs.nodejs_22 ];
            PLAYWRIGHT_BROWSERS_PATH = "${browsers}";
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
            # pin fonts so line counts and widths match across machines
            FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
            shellHook = ''
              for p in ${browsers}/chromium_headless_shell-*/chrome-headless-shell-linux*/chrome-headless-shell; do
                export LAYOUT_PROBE_CHROMIUM="$p"
              done
              # only inside the repo itself: entering the shell from elsewhere must not npm-install there
              if [ -f package.json ] && grep -q '"name": "layout-probe"' package.json && [ ! -d node_modules/playwright-core ]; then
                npm ci --no-audit --no-fund --loglevel=error
              fi
            '';
          };
        });
    };
}
