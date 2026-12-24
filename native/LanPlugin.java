package org.neondrift.racer;

import android.content.Context;
import android.net.wifi.WifiManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Lan")
public class LanPlugin extends Plugin {
    private final LanCore core = new LanCore((type, id, data) -> {
        JSObject o = new JSObject();
        o.put("type", type);
        o.put("id", id);
        o.put("data", data);
        notifyListeners("lan", o);
    });
    private WifiManager.MulticastLock lock;

    @Override
    public void load() {
        WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifi != null) {
            lock = wifi.createMulticastLock("neondrift");
            lock.setReferenceCounted(false);
        }
    }

    @PluginMethod
    public void host(PluginCall call) {
        try {
            core.host();
            JSObject o = new JSObject();
            o.put("ips", new JSArray(LanCore.addresses()));
            call.resolve(o);
        } catch (Exception e) { call.reject("Cannot host: " + e.getMessage()); }
    }

    @PluginMethod
    public void discover(PluginCall call) {
        try {
            if (lock != null) lock.acquire();
            core.discover();
            call.resolve();
        } catch (Exception e) { call.reject("Cannot search: " + e.getMessage()); }
    }

    @PluginMethod
    public void connect(PluginCall call) { core.connect(call.getString("ip", "")); call.resolve(); }

    @PluginMethod
    public void announce(PluginCall call) { core.announce(call.getString("data")); call.resolve(); }

    @PluginMethod
    public void send(PluginCall call) { core.send(call.getInt("id", 0), call.getString("data", "")); call.resolve(); }

    @PluginMethod
    public void kick(PluginCall call) { core.kick(call.getInt("id", 0)); call.resolve(); }

    @PluginMethod
    public void stop(PluginCall call) {
        core.stop();
        if (lock != null && lock.isHeld()) lock.release();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() { core.stop(); }
}
