use super::*;
use chrono::{DateTime, TimeDelta, Utc};
use std::{collections::HashMap, sync::Mutex, time::Instant};

#[derive(Default)]
pub struct Limits {
    active: Mutex<HashSet<String>>,
    blocked: Mutex<HashMap<String, DateTime<Utc>>>,
    cleanup: Mutex<Option<Instant>>,
}
pub struct Slot<'a>(&'a Limits, String);
impl Drop for Slot<'_> {
    fn drop(&mut self) {
        self.0.active.lock().unwrap().remove(&self.1);
    }
}
fn busy(reset: DateTime<Utc>) -> Error {
    Error::limited(
        "Too many messages. Please try again later.",
        (reset - Utc::now())
            .num_milliseconds()
            .max(0)
            .div_euclid(1000) as u64
            + 1,
    )
}
impl Limits {
    pub fn acquire(&self, key: &str) -> Result<Slot<'_>> {
        let mut map = self.active.lock().unwrap();
        if map.len() >= 5 || !map.insert(key.into()) {
            return Err(Error::limited(
                "Please wait for your previous message to finish.",
                2,
            ));
        }
        Ok(Slot(self, key.into()))
    }
    pub async fn cleanup(&self, pool: &PgPool) {
        {
            let mut time = self.cleanup.lock().unwrap();
            if time.is_some_and(|t| t.elapsed() < Duration::from_secs(3600)) {
                return;
            }
            *time = Some(Instant::now());
        }
        let _ = tokio::time::timeout(
            Duration::from_millis(500),
            sqlx::query("DELETE FROM chat_rate_limits WHERE reset_at < NOW()-interval '24 hours'")
                .execute(pool),
        )
        .await;
    }
    pub fn warm(&self, keys: &[String]) -> Result<()> {
        let blocked = self.blocked.lock().unwrap();
        if let Some(reset) = keys.iter().filter_map(|k| blocked.get(k)).max()
            && *reset > Utc::now()
        {
            return Err(busy(*reset));
        }
        Ok(())
    }
    pub async fn consume(&self, pool: &PgPool, keys: &[String], limits: &[i32]) -> Result<()> {
        let now = Utc::now();
        for (i, (key, max)) in keys.iter().zip(limits).enumerate() {
            let reset = now
                + if i % 2 == 0 {
                    TimeDelta::minutes(1)
                } else {
                    TimeDelta::days(1)
                };
            let (count, reset) = sqlx::query_as::<_, (i32, DateTime<Utc>)>(
                "INSERT INTO chat_rate_limits AS t(key,count,reset_at,updated_at)
                 VALUES($1,1,$2,now())
                 ON CONFLICT(key) DO UPDATE SET
                   count=CASE WHEN t.reset_at<=now() THEN 1 ELSE t.count+1 END,
                   reset_at=CASE WHEN t.reset_at<=now() THEN excluded.reset_at ELSE t.reset_at END,
                   updated_at=now()
                 RETURNING count,reset_at",
            )
            .bind(key)
            .bind(reset)
            .fetch_one(pool)
            .await
            .map_err(|_| unavailable())?;
            if count > *max {
                let mut blocked = self.blocked.lock().unwrap();
                if blocked.len() >= 5000 {
                    blocked.retain(|_, t| *t > now);
                    if blocked.len() >= 5000 {
                        let oldest = blocked.iter().min_by_key(|(_, t)| **t).unwrap().0.clone();
                        blocked.remove(&oldest);
                    }
                }
                blocked.insert(key.clone(), reset);
                return Err(busy(reset));
            }
        }
        Ok(())
    }
}

#[test]
fn slot_release() {
    let state = Limits::default();
    let held: Vec<_> = (0..5)
        .map(|n| state.acquire(&n.to_string()).unwrap())
        .collect();
    assert!(state.acquire("6").is_err());
    drop(held);
    let first = state.acquire("1").unwrap();
    assert!(state.acquire("1").is_err());
    drop(first);
    assert!(state.acquire("1").is_ok());
}
#[tokio::test]
async fn cancelled_future_releases_slot() {
    let state = Limits::default();
    let _ = tokio::time::timeout(Duration::from_millis(5), async {
        let _permit = state.acquire("one").unwrap();
        std::future::pending::<()>().await;
    })
    .await;
    assert!(state.acquire("one").is_ok());
}
