import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const stateChangingMethods = ['POST', 'PUT', 'PATCH', 'DELETE'];

    if (!stateChangingMethods.includes(request.method.toUpperCase())) {
      return true;
    }

    const header = request.headers['x-requested-with'];
    if (header !== 'crm') {
      throw new ForbiddenException('Missing or invalid CSRF header');
    }

    return true;
  }
}
