import os
import re

app_dir = "/Users/mimanshverma/.gemini/antigravity-ide/scratch/instilify/app"

for filename in os.listdir(app_dir):
    if not filename.endswith(".tsx"):
        continue
        
    filepath = os.path.join(app_dir, filename)
    with open(filepath, "r") as f:
        content = f.read()
        
    if "FeatureGate" not in content:
        continue
        
    # Remove import
    content = re.sub(r"import\s*\{\s*FeatureGate\s*\}\s*from\s*['\"]@/components/FeatureGate['\"];\n?", "", content)
    
    # Remove wrappers:
    # <FeatureGate feature="...">
    #   <Content />
    # </FeatureGate>
    
    # Simple replace
    content = re.sub(r"<FeatureGate[^>]*>\s*([\s\S]*?)\s*</FeatureGate>", r"\1", content)
    
    with open(filepath, "w") as f:
        f.write(content)
        
    print(f"Removed FeatureGate from {filename}")
