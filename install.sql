CREATE TABLE IF NOT EXISTS `gang_attendance` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `identifier` VARCHAR(64) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `gang` VARCHAR(50) NOT NULL,
  `checkin_ts` INT NOT NULL,
  `checkout_ts` INT NULL,
  `duration` INT NOT NULL DEFAULT 0,
  `checkin_img` VARCHAR(100) NULL,
  `checkout_img` VARCHAR(100) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_identifier_gang` (`identifier`, `gang`),
  KEY `idx_checkin` (`checkin_ts`)
);

-- ถ้าเคยสร้างตารางเวอร์ชันก่อนหน้าแล้ว ให้รัน 2 บรรทัดนี้เพิ่ม:
-- ALTER TABLE `gang_attendance` ADD COLUMN `checkin_img` VARCHAR(100) NULL;
-- ALTER TABLE `gang_attendance` ADD COLUMN `checkout_img` VARCHAR(100) NULL;
