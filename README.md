sql
CREATE TABLE stations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  station_name VARCHAR(50) NOT NULL,
  line_number VARCHAR(20) NOT NULL,
  line_color VARCHAR(20),
  area_tags VARCHAR(100),
  summary VARCHAR(255),
  lat DECIMAL(10, 7) NOT NULL,
  lng DECIMAL(10, 7) NOT NULL,
  radius_m INT DEFAULT 1000
);

CREATE TABLE picked_places (
  id INT AUTO_INCREMENT PRIMARY KEY,
  station_id INT NOT NULL,
  category VARCHAR(20) NOT NULL,
  food_type VARCHAR(30),
  place_name VARCHAR(100) NOT NULL,
  road_address VARCHAR(255),
  distance_m INT,
  lat DECIMAL(10, 7),
  lng DECIMAL(10, 7),
  naver_url VARCHAR(500),
  shared_count INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE CASCADE
);

CREATE TABLE spin_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  station_id INT NOT NULL,
  spin_type VARCHAR(20) NOT NULL,
  category VARCHAR(20),
  food_type VARCHAR(30),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE CASCADE
);
