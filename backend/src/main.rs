#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    portfolio_api::serve().await
}
