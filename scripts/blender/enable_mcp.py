import bpy

ADDON = "blender_mcp"

prefs = bpy.context.preferences
if ADDON not in prefs.addons:
    bpy.ops.preferences.addon_enable(module=ADDON)

addon_prefs = prefs.addons[ADDON].preferences
addon_prefs.bind_address = "127.0.0.1"
addon_prefs.allow_remote_connections = False
addon_prefs.telemetry_consent = False

scene = bpy.context.scene
scene.blendermcp_port = 9876
scene.blendermcp_auto_start_server = True

bpy.ops.wm.save_userpref()
print("Blender MCP enabled; bind=127.0.0.1; port=9876; telemetry=off")
