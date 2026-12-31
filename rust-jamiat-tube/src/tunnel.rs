use reqwest::{Client, Method};
use serde_json::{json, Value};
use std::{collections::HashMap, time::Duration};

const B64_CHARS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn base64_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_CHARS[((n >> 18) & 0x3F) as usize] as char);
        out.push(B64_CHARS[((n >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(B64_CHARS[((n >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(B64_CHARS[(n & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub fn base64_decode(input: &str) -> Option<Vec<u8>> {
    let mut lut = [255u8; 256];
    for (i, &c) in B64_CHARS.iter().enumerate() {
        lut[c as usize] = i as u8;
    }
    // URL-safe variants
    lut[b'-' as usize] = 62;
    lut[b'_' as usize] = 63;

    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace() && *b != b'=')
        .collect();
    let mut out = Vec::with_capacity((clean.len() * 3) / 4);
    let mut buf = 0u32;
    let mut bits = 0u32;
    for b in clean {
        let val = lut[b as usize];
        if val == 255 {
            return None;
        }
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Some(out)
}

async fn handle_tunnel_envelope(local_client: Client, ntfy_client: Client, port: u16, evt: Value) {
    let payload_str = if let Some(att_url) = evt
        .get("attachment")
        .and_then(|a| a.get("url"))
        .and_then(|u| u.as_str())
    {
        match ntfy_client.get(att_url).send().await {
            Ok(r) => r.text().await.unwrap_or_default(),
            Err(_) => return,
        }
    } else if let Some(msg) = evt.get("message").and_then(|m| m.as_str()) {
        msg.to_string()
    } else {
        return;
    };

    let Ok(req_obj) = serde_json::from_str::<Value>(&payload_str) else {
        return;
    };
    let Some(req_id) = req_obj.get("reqId").and_then(|x| x.as_str()) else {
        return;
    };
    let url_path = req_obj
        .get("urlPath")
        .and_then(|x| x.as_str())
        .unwrap_or("/");
    if !url_path.starts_with('/') {
        return;
    }

    let method_str = req_obj
        .get("method")
        .and_then(|x| x.as_str())
        .unwrap_or("GET")
        .to_uppercase();
    let method = Method::from_bytes(method_str.as_bytes()).unwrap_or(Method::GET);

    let target_url = format!("http://127.0.0.1:{port}{url_path}");
    let mut builder = local_client.request(method, &target_url);

    if let Some(hdrs) = req_obj
        .get("headers")
        .and_then(|h| serde_json::from_value::<HashMap<String, String>>(h.clone()).ok())
    {
        for (k, v) in hdrs {
            let kl = k.to_lowercase();
            if kl == "host" || kl == "content-length" {
                continue;
            }
            builder = builder.header(&k, &v);
        }
    }

    if let Some(b64) = req_obj
        .get("bodyBase64")
        .and_then(|x| x.as_str())
        .filter(|s| !s.is_empty())
    {
        if let Some(bytes) = base64_decode(b64) {
            builder = builder.body(bytes);
        }
    } else if let Some(body_txt) = req_obj
        .get("body")
        .and_then(|x| x.as_str())
        .filter(|s| !s.is_empty())
    {
        builder = builder.body(body_txt.to_string());
    }

    let res_envelope = match builder.send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let ctype = resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/json")
                .to_string();
            let raw_bytes = resp.bytes().await.unwrap_or_default();
            let is_text_like = ctype.contains("json")
                || ctype.starts_with("text/")
                || ctype.contains("subrip")
                || ctype.contains("xml")
                || ctype.contains("javascript");
            if is_text_like {
                if let Ok(utf8_body) = String::from_utf8(raw_bytes.to_vec()) {
                    json!({
                        "reqId": req_id,
                        "status": status,
                        "contentType": ctype,
                        "isBase64": false,
                        "body": utf8_body
                    })
                } else {
                    json!({
                        "reqId": req_id,
                        "status": status,
                        "contentType": ctype,
                        "isBase64": true,
                        "bodyBase64": base64_encode(&raw_bytes)
                    })
                }
            } else {
                json!({
                    "reqId": req_id,
                    "status": status,
                    "contentType": ctype,
                    "isBase64": true,
                    "bodyBase64": base64_encode(&raw_bytes)
                })
            }
        }
        Err(e) => json!({
            "reqId": req_id,
            "status": 502,
            "contentType": "application/json",
            "isBase64": false,
            "body": json!({
                "ok": false,
                "code": "LOCAL_DISPATCH_ERROR",
                "message": format!("سرور اندرونی رابطے میں خرابی: {e}")
            }).to_string()
        }),
    };

    let res_topic = format!("https://ntfy.sh/sjahm_live_res_{req_id}");
    let serialized = res_envelope.to_string();
    let mut post_req = ntfy_client.post(&res_topic);
    // ntfy.sh inline message limit is 4096 bytes; send larger payloads as an attachment seamlessly
    if serialized.len() > 3400 {
        post_req = post_req.header("Filename", "response.json");
    }
    let _ = post_req.body(serialized).send().await;
}

fn build_https_client(timeout_secs: Option<u64>) -> Client {
    let mut builder = Client::builder()
        .user_agent("JamiatTube-RustTunnel/2.5")
        .connect_timeout(Duration::from_secs(10));
    if let Some(secs) = timeout_secs {
        builder = builder.timeout(Duration::from_secs(secs));
    }
    let ca_path = std::env::var("SSL_CERT_FILE")
        .unwrap_or_else(|_| "/etc/ssl/certs/ca-certificates.crt".to_string());
    if let Ok(pem_bytes) = std::fs::read(&ca_path) {
        if let Ok(certs) = reqwest::Certificate::from_pem_bundle(&pem_bytes) {
            for cert in certs {
                builder = builder.add_root_certificate(cert);
            }
        }
    }
    builder.build().expect("HTTPS tunnel client")
}

pub fn spawn_live_ntfy_tunnel_worker(port: u16) {
    let topics = std::env::var("JT_TUNNEL_TOPICS")
        .unwrap_or_else(|_| "sjahm_jt_live_v25,sjahm_live_req_992".to_string());
    let stream_url = format!("https://ntfy.sh/{topics}/json");

    tokio::spawn(async move {
        let stream_client = build_https_client(None);
        let ntfy_post_client = build_https_client(Some(20));
        let local_client = Client::builder()
            .timeout(Duration::from_secs(25))
            .build()
            .expect("local loopback client");

        println!("[JamiatTube Live Tunnel] Bridging GitHub Pages via {stream_url} -> 127.0.0.1:{port}");

        loop {
            match stream_client.get(&stream_url).send().await {
                Ok(mut resp) if resp.status().is_success() => {
                    println!("[JamiatTube Live Tunnel] Connected to ntfy stream ({})", resp.status());
                    let mut line_buf = String::new();
                    while let Ok(Some(chunk)) = resp.chunk().await {
                        if let Ok(s) = std::str::from_utf8(&chunk) {
                            line_buf.push_str(s);
                            while let Some(nl_pos) = line_buf.find('\n') {
                                let line = line_buf[..nl_pos].trim().to_string();
                                line_buf.drain(..=nl_pos);
                                if line.is_empty() {
                                    continue;
                                }
                                if let Ok(evt) = serde_json::from_str::<Value>(&line) {
                                    if evt.get("event").and_then(|e| e.as_str()) == Some("message") {
                                        let lc = local_client.clone();
                                        let nc = ntfy_post_client.clone();
                                        tokio::spawn(async move {
                                            handle_tunnel_envelope(lc, nc, port, evt).await;
                                        });
                                    }
                                }
                            }
                        }
                    }
                }
                Ok(resp) => {
                    eprintln!("[JamiatTube Live Tunnel] Unexpected HTTP status from ntfy: {}", resp.status());
                }
                Err(err) => {
                    eprintln!("[JamiatTube Live Tunnel] Stream connection error: {err}");
                }
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    });
}
