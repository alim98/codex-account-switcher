"""Package a VS Code extension folder into a .vsix the way vsce lays it out."""
import json, os, re, sys, zipfile
from xml.sax.saxutils import escape, quoteattr

src = sys.argv[1]
pkg = json.load(open(os.path.join(src, "package.json")))
out = os.path.join(src, f"{pkg['name']}-{pkg['version']}.vsix")

files = {  # path inside the vsix -> file on disk
    "extension/package.json": "package.json",
    "extension/extension.js": "extension.js",
    "extension/README.md": "README.md",
    "extension/LICENSE.txt": "LICENSE",
    "extension/icon.png": pkg["icon"],
}
banner = pkg.get("galleryBanner", {})
kind = ",".join(pkg.get("extensionKind", []))
a = lambda s: quoteattr(str(s))

manifest = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id={a(pkg['name'])} Version={a(pkg['version'])} Publisher={a(pkg['publisher'])} />
    <DisplayName>{escape(pkg['displayName'])}</DisplayName>
    <Description xml:space="preserve">{escape(pkg['description'])}</Description>
    <Tags>{escape(','.join(pkg.get('keywords', []) + ['keybindings']))}</Tags>
    <Categories>{escape(','.join(pkg.get('categories', [])))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value={a(pkg['engines']['vscode'])} />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value={a(kind)} />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
      <Property Id="Microsoft.VisualStudio.Services.Branding.Color" Value={a(banner.get('color', ''))} />
      <Property Id="Microsoft.VisualStudio.Services.Branding.Theme" Value={a(banner.get('theme', 'dark'))} />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
      <Property Id="Microsoft.VisualStudio.Services.Content.Pricing" Value="Free" />
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/icon.png</Icon>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/icon.png" Addressable="true" />
  </Assets>
</PackageManifest>
"""
content_types = ('<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                 '<Default Extension=".json" ContentType="application/json"/>'
                 '<Default Extension=".js" ContentType="application/javascript"/>'
                 '<Default Extension=".md" ContentType="text/markdown"/>'
                 '<Default Extension=".txt" ContentType="text/plain"/>'
                 '<Default Extension=".png" ContentType="image/png"/>'
                 '<Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>')

# Marketplace only shows README images with absolute https URLs (like vsce, rewrite relative ones).
readme = open(os.path.join(src, "README.md"), encoding="utf-8").read()
repo = pkg.get("repository", {})
repo_url = repo.get("url", "") if isinstance(repo, dict) else repo
m = re.match(r"(?:git\+)?https://github\.com/([^/]+)/([^/.]+)", repo_url or "")
img = re.compile(r"!\[([^\]]*)\]\((?!https?://)([^)]+)\)")
if m:
    base = f"https://raw.githubusercontent.com/{m.group(1)}/{m.group(2)}/main/"
    readme = img.sub(lambda g: f"![{g.group(1)}]({base}{g.group(2)})", readme)
elif img.search(readme):
    print("WARNING: no GitHub repository in package.json; relative README images were left out of the vsix")
    readme = re.sub(r"\n?!\[[^\]]*\]\((?!https?://)[^)]+\)\n?", "\n", readme)

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", content_types)
    z.writestr("extension.vsixmanifest", manifest)
    for inner, rel in files.items():
        if inner == "extension/README.md":
            z.writestr(inner, readme)
        else:
            z.write(os.path.join(src, rel), inner)
print(out)
