import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Configuration } from "../../config/configuration";
import { BackupAdminGuard } from "./backup-admin.guard";

function contextWithToken(token?: string): any {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers: token ? { "x-backup-token": token } : {} }),
    }),
  };
}

describe("BackupAdminGuard", () => {
  it("allows requests with the configured admin token", () => {
    const config = {
      get: () => ({ adminToken: "secret-token" }),
    } as unknown as ConfigService<Configuration, true>;
    const guard = new BackupAdminGuard(config);
    expect(guard.canActivate(contextWithToken("secret-token"))).toBe(true);
  });

  it("rejects missing or invalid tokens", () => {
    const config = {
      get: () => ({ adminToken: "secret-token" }),
    } as unknown as ConfigService<Configuration, true>;
    const guard = new BackupAdminGuard(config);
    expect(() => guard.canActivate(contextWithToken())).toThrow(
      UnauthorizedException,
    );
    expect(() => guard.canActivate(contextWithToken("wrong"))).toThrow(
      UnauthorizedException,
    );
  });

  it("fails closed when admin token is not configured", () => {
    const config = {
      get: () => ({ adminToken: "" }),
    } as unknown as ConfigService<Configuration, true>;
    const guard = new BackupAdminGuard(config);
    expect(() => guard.canActivate(contextWithToken("anything"))).toThrow(
      BadRequestException,
    );
  });
});
