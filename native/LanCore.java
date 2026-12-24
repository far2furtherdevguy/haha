package org.neondrift.racer;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** Local network play: TCP lines between phones, UDP broadcast to find hosts. No Android imports. */
public class LanCore {
    public interface Listener { void event(String type, int id, String data); }

    private static final int TCP = 47601, UDP = 47600, MAX_PEERS = 5;
    private static final String MAGIC = "NEONDRIFT1 ";
    private final Listener listener;
    private final Map<Integer, Peer> peers = new ConcurrentHashMap<>();
    private volatile int generation = 0;
    private volatile String beacon = null;
    private ServerSocket server;
    private DatagramSocket udp;
    private int nextId = 1;

    public LanCore(Listener l) { listener = l; }

    private class Peer {
        final Socket socket;
        final int id, gen;
        final LinkedBlockingQueue<String> out = new LinkedBlockingQueue<>(400);
        volatile boolean open = true;

        Peer(Socket s, int id, int gen) throws IOException {
            this.socket = s; this.id = id; this.gen = gen;
            s.setTcpNoDelay(true);
            s.setSoTimeout(10000);
        }

        void start() {
            new Thread(this::write).start();
            new Thread(this::read).start();
        }

        void write() {
            try (OutputStream o = socket.getOutputStream()) {
                while (open) {
                    String line = out.poll(2, TimeUnit.SECONDS);   // empty line keeps the link alive
                    o.write(((line == null ? "" : line) + "\n").getBytes(StandardCharsets.UTF_8));
                    o.flush();
                }
            } catch (Exception e) { close(); }
        }

        void read() {
            try (BufferedReader r = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))) {
                StringBuilder sb = new StringBuilder();
                int ch;
                while (open && (ch = r.read()) >= 0) {
                    if (ch != '\n') {
                        if (sb.length() > 20000) break;            // not one of ours
                        sb.append((char) ch);
                    } else if (sb.length() > 0) {
                        if (gen == generation) listener.event("msg", id, sb.toString());
                        sb.setLength(0);
                    }
                }
            } catch (Exception ignored) { }
            close();
        }

        synchronized void close() {
            if (!open) return;
            open = false;
            try { socket.close(); } catch (IOException ignored) { }
            peers.remove(id, this);
            if (gen == generation) listener.event("leave", id, "");
        }
    }

    public synchronized void host() throws IOException {
        stop();
        final int gen = generation;
        server = new ServerSocket();
        server.setReuseAddress(true);
        server.bind(new InetSocketAddress(TCP));
        final ServerSocket srv = server;
        nextId = 1;
        new Thread(() -> {
            while (gen == generation) {
                try {
                    Socket s = srv.accept();
                    if (peers.size() >= MAX_PEERS) { s.close(); continue; }
                    Peer p = new Peer(s, nextId++, gen);
                    peers.put(p.id, p);
                    listener.event("join", p.id, "");
                    p.start();
                } catch (IOException e) { if (srv.isClosed()) return; }
            }
        }).start();
        final DatagramSocket out = new DatagramSocket();
        out.setBroadcast(true);
        udp = out;
        new Thread(() -> {
            while (gen == generation && !out.isClosed()) {
                try {
                    String b = beacon;
                    if (b != null) {
                        byte[] bytes = (MAGIC + b).getBytes(StandardCharsets.UTF_8);
                        for (InetAddress a : broadcastAddresses()) {
                            try { out.send(new DatagramPacket(bytes, bytes.length, a, UDP)); } catch (IOException ignored) { }
                        }
                    }
                    Thread.sleep(1000);
                } catch (Exception e) { return; }
            }
        }).start();
    }

    public void announce(String data) { beacon = data; }

    public synchronized void discover() throws IOException {
        stop();
        final int gen = generation;
        final DatagramSocket in = new DatagramSocket(null);
        in.setReuseAddress(true);
        in.bind(new InetSocketAddress(UDP));
        udp = in;
        new Thread(() -> {
            byte[] buf = new byte[2048];
            while (gen == generation) {
                try {
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    in.receive(p);
                    String s = new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8);
                    if (s.startsWith(MAGIC) && gen == generation) {
                        listener.event("found", 0, p.getAddress().getHostAddress() + " " + s.substring(MAGIC.length()));
                    }
                } catch (IOException e) { return; }
            }
        }).start();
    }

    public synchronized void connect(String ip) {
        stop();
        final int gen = generation;
        new Thread(() -> {
            try {
                Socket s = new Socket();
                s.connect(new InetSocketAddress(ip, TCP), 4000);
                synchronized (this) {
                    if (gen != generation) { s.close(); return; }
                    Peer p = new Peer(s, 0, gen);
                    peers.put(0, p);
                    listener.event("connected", 0, "");
                    p.start();
                }
            } catch (IOException e) { if (gen == generation) listener.event("failed", 0, ""); }
        }).start();
    }

    /** id 0 is the host, when we are a joiner. */
    public void send(int id, String data) {
        Peer p = peers.get(id);
        if (p != null && !p.out.offer(data)) p.close();   // peer stopped reading
    }

    public void kick(int id) {
        Peer p = peers.get(id);
        if (p != null) p.close();
    }

    public synchronized void stop() {
        generation++;
        beacon = null;
        if (server != null) { try { server.close(); } catch (IOException ignored) { } server = null; }
        if (udp != null) { udp.close(); udp = null; }
        for (Peer p : new ArrayList<>(peers.values())) p.close();
        peers.clear();
    }

    private static List<InetAddress> broadcastAddresses() {
        List<InetAddress> out = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getBroadcast() != null) out.add(a.getBroadcast());
            }
            out.add(InetAddress.getByName("255.255.255.255"));
        } catch (IOException ignored) { }
        return out;
    }

    /** Private addresses of this phone (Wi-Fi or hotspot), to read out to friends. */
    public static List<String> addresses() {
        List<String> out = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback() || n.getName().startsWith("rmnet") || n.getName().startsWith("ccmni")) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses()))
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) out.add(a.getHostAddress());
            }
        } catch (IOException ignored) { }
        return out;
    }
}
